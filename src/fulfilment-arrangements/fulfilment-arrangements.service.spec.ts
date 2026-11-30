
import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { FulfilmentArrangementsService } from './fulfilment-arrangements.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateFulfilmentArrangementDto } from './dto/create-fulfilment-arrangement.dto.js';
import type { CreateCounterproposalDto } from './dto/create-counterproposal.dto.js';

describe('FulfilmentArrangementsService', () => {
  let service: FulfilmentArrangementsService;

  // Mock Prisma methods to isolate fulfilment business logic
  // from the actual PostgreSQL database.
  const prisma = {
    restaurant_profiles: {
      findUnique: vi.fn(),
    },
    producer_profiles: {
      findUnique: vi.fn(),
    },
    purchase_requests: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    fulfilment_arrangements: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  };

  // Sample profiles representing the two parties involved in an order.
  const restaurant = {
    id: 'restaurant-1',
    user_id: 'restaurant-user-1',
  };

  const producer = {
    id: 'producer-1',
    user_id: 'producer-user-1',
  };

  // Fulfilment arrangements can only be proposed for accepted orders.
  const purchaseRequest = {
    id: 'request-1',
    restaurant_id: 'restaurant-1',
    status: 'ACCEPTED',
  };

  // Sample pending delivery arrangement associated with an accepted order.
  const arrangement = {
    id: 'arrangement-1',
    purchase_request_id: 'request-1',
    method: 'DELIVERY',
    delivery_address: '10 Main Street',
    pickup_point: null,
    preferred_date: new Date('2026-12-02'),
    preferred_time: new Date('1970-01-01T10:00:00.000Z'),
    message: 'Please deliver in the morning.',
    status: 'PENDING',
    updated_at: new Date('2026-11-29T08:00:00.000Z'),
    purchase_requests: purchaseRequest,
  };

  // Sample original delivery proposal submitted by a restaurant.
  const deliveryDto: CreateFulfilmentArrangementDto = {
    purchaseRequestId: 'request-1',
    method: 'DELIVERY',
    deliveryAddress: '10 Main Street',
    preferredDate: '2026-12-02',
    preferredTime: '10:00',
    message: 'Please deliver in the morning.',
  };

  // Sample pickup proposal used for counterproposals and revisions.
  const pickupDto: CreateCounterproposalDto = {
    method: 'PICKUP',
    pickupPoint: 'Green Harvest Farm',
    preferredDate: '2026-12-03',
    preferredTime: '14:00',
    message: 'Pickup is more convenient.',
  };

  beforeEach(async () => {
    // Reset mock implementations and call history between tests.
    vi.resetAllMocks();

    // Use a fixed system date to keep date validation tests
    // independent of the actual date on which they are executed.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-29T09:00:00.000Z'));

    // Provide valid profiles and an accepted purchase request by default.
    prisma.restaurant_profiles.findUnique.mockResolvedValue(
      restaurant,
    );

    prisma.producer_profiles.findUnique.mockResolvedValue(
      producer,
    );

    prisma.purchase_requests.findFirst.mockResolvedValue(
      purchaseRequest,
    );

    // A count of one represents a successful conditional update.
    prisma.purchase_requests.updateMany.mockResolvedValue({
      count: 1,
    });

    prisma.fulfilment_arrangements.findFirst.mockResolvedValue(
      arrangement,
    );

    prisma.fulfilment_arrangements.updateMany.mockResolvedValue({
      count: 1,
    });

    // Execute transaction callbacks using the mocked Prisma client.
    // This allows transaction-related service logic to be tested
    // without performing actual database transactions.
    prisma.$transaction.mockImplementation(
      async (callback: (tx: typeof prisma) => Promise<unknown>) =>
        callback(prisma),
    );

    // Initialize the service with the mocked Prisma dependency.
    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          FulfilmentArrangementsService,
          {
            provide: PrismaService,
            useValue: prisma,
          },
        ],
      }).compile();

    service = module.get<FulfilmentArrangementsService>(
      FulfilmentArrangementsService,
    );
  });

  afterEach(() => {
    // Restore the real system clock after each test.
    vi.useRealTimers();
  });

  // Verify that the service is initialized successfully.
  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // Test arrangement creation, ownership and proposal validation.
  describe('create', () => {
    it('should create a pending delivery arrangement', async () => {
      prisma.fulfilment_arrangements.create.mockResolvedValue(
        arrangement,
      );

      const result = await service.create(
        'restaurant-user-1',
        deliveryDto,
      );

      // Verify that delivery details are mapped correctly
      // and the new arrangement awaits producer confirmation.
      expect(
        prisma.fulfilment_arrangements.create,
      ).toHaveBeenCalledWith({
        data: {
          purchase_request_id: 'request-1',
          method: 'DELIVERY',
          delivery_address: '10 Main Street',
          pickup_point: null,
          preferred_date: new Date('2026-12-02'),
          preferred_time: new Date(
            '1970-01-01T10:00:00.000Z',
          ),
          message: 'Please deliver in the morning.',
          status: 'PENDING',
        },
      });

      expect(result).toEqual(arrangement);
    });

    it('should create a pending pickup arrangement', async () => {
      const pickupArrangement = {
        ...arrangement,
        method: 'PICKUP',
        delivery_address: null,
        pickup_point: 'Green Harvest Farm',
      };

      prisma.fulfilment_arrangements.create.mockResolvedValue(
        pickupArrangement,
      );

      const result = await service.create(
        'restaurant-user-1',
        {
          purchaseRequestId: 'request-1',
          ...pickupDto,
        },
      );

      // Pickup requires a collection point instead of a delivery address.
      expect(
        prisma.fulfilment_arrangements.create,
      ).toHaveBeenCalledWith({
        data: expect.objectContaining({
          method: 'PICKUP',
          delivery_address: null,
          pickup_point: 'Green Harvest Farm',
          status: 'PENDING',
        }),
      });

      expect(result).toEqual(pickupArrangement);
    });

    it('should reject a user without a restaurant profile', async () => {
      prisma.restaurant_profiles.findUnique.mockResolvedValue(null);

      await expect(
        service.create('unknown-user', deliveryDto),
      ).rejects.toThrow(NotFoundException);

      // Invalid users must not initiate a database transaction.
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should reject a missing or inaccessible purchase request', async () => {
      prisma.purchase_requests.findFirst.mockResolvedValue(null);

      await expect(
        service.create('restaurant-user-1', deliveryDto),
      ).rejects.toThrow(NotFoundException);

      // Restrict the purchase request lookup to the current restaurant.
      expect(
        prisma.purchase_requests.findFirst,
      ).toHaveBeenCalledWith({
        where: {
          id: 'request-1',
          restaurant_id: 'restaurant-1',
        },
      });

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should reject an order that has not been accepted', async () => {
      // Simulate an order still awaiting producer approval.
      prisma.purchase_requests.findFirst.mockResolvedValue({
        ...purchaseRequest,
        status: 'SUBMITTED',
      });

      await expect(
        service.create('restaurant-user-1', deliveryDto),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should reject a preferred date in the past', async () => {
      // The proposed date must not precede the fixed system date.
      await expect(
        service.create('restaurant-user-1', {
          ...deliveryDto,
          preferredDate: '2026-11-28',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should reject an invalid calendar date', async () => {
      await expect(
        service.create('restaurant-user-1', {
          ...deliveryDto,
          preferredDate: '2026-12-32',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject delivery without a valid address', async () => {
      await expect(
        service.create('restaurant-user-1', {
          ...deliveryDto,
          deliveryAddress: '   ',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject pickup without a valid pickup point', async () => {
      await expect(
        service.create('restaurant-user-1', {
          purchaseRequestId: 'request-1',
          ...pickupDto,
          pickupPoint: '',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject an invalid preferred time', async () => {
      // Preferred times must follow the valid 24-hour HH:MM format.
      await expect(
        service.create('restaurant-user-1', {
          ...deliveryDto,
          preferredTime: '25:30',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject a message exceeding 500 characters', async () => {
      await expect(
        service.create('restaurant-user-1', {
          ...deliveryDto,
          message: 'a'.repeat(501),
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject a duplicate arrangement', async () => {
      // Simulate Prisma's unique constraint violation.
      // Each purchase request can have only one arrangement record.
      prisma.fulfilment_arrangements.create.mockRejectedValue({
        code: 'P2002',
      });

      await expect(
        service.create('restaurant-user-1', deliveryDto),
      ).rejects.toThrow(ConflictException);
    });

    it('should reject creation when the order status has changed', async () => {
      // A zero update count simulates an order that no longer
      // satisfies the required conditions for arrangement.
      prisma.purchase_requests.updateMany.mockResolvedValue({
        count: 0,
      });

      await expect(
        service.create('restaurant-user-1', deliveryDto),
      ).rejects.toThrow(ConflictException);

      // Do not create an arrangement after a failed conditional update.
      expect(
        prisma.fulfilment_arrangements.create,
      ).not.toHaveBeenCalled();
    });
  });

  // Test arrangement retrieval and access by the parties involved.
  describe('findByRequest', () => {
    beforeEach(() => {
      // Simulate a purchase request containing the restaurant,
      // producer and associated arrangement information.
      prisma.purchase_requests.findUnique.mockResolvedValue({
        ...purchaseRequest,
        restaurant_profiles: {
          user_id: 'restaurant-user-1',
        },
        product_listings: {
          producer_profiles: {
            user_id: 'producer-user-1',
          },
        },
        fulfilment_arrangements: arrangement,
      });
    });

    it('should allow the restaurant to view its arrangement', async () => {
      const result = await service.findByRequest(
        'restaurant-user-1',
        'request-1',
      );

      expect(result).toEqual(arrangement);
    });

    it('should allow the producer to view its arrangement', async () => {
      const result = await service.findByRequest(
        'producer-user-1',
        'request-1',
      );

      expect(result).toEqual(arrangement);
    });

    it('should prevent unrelated users from viewing an arrangement', async () => {
      // Only the restaurant and producer associated with the order
      // are permitted to view its fulfilment arrangement.
      await expect(
        service.findByRequest('other-user', 'request-1'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should reject a nonexistent purchase request', async () => {
      prisma.purchase_requests.findUnique.mockResolvedValue(null);

      await expect(
        service.findByRequest(
          'restaurant-user-1',
          'unknown-request',
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // Test producer confirmation, ownership and valid status transitions.
  describe('confirm', () => {
    it('should confirm an arrangement and mark the order as arranged', async () => {
      const confirmedArrangement = {
        ...arrangement,
        status: 'CONFIRMED',
      };

      prisma.fulfilment_arrangements.findUnique.mockResolvedValue(
        confirmedArrangement,
      );

      const result = await service.confirm(
        'producer-user-1',
        'arrangement-1',
      );

      // Confirmation changes the purchase request from
      // ACCEPTED to ARRANGED.
      expect(
        prisma.purchase_requests.updateMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'ARRANGED',
          }),
        }),
      );

      // The arrangement itself changes from PENDING to CONFIRMED.
      expect(
        prisma.fulfilment_arrangements.updateMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'CONFIRMED',
          }),
        }),
      );

      expect(result).toEqual(confirmedArrangement);
    });

    it('should reject confirmation without a producer profile', async () => {
      prisma.producer_profiles.findUnique.mockResolvedValue(null);

      await expect(
        service.confirm('unknown-user', 'arrangement-1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('should reject an arrangement not belonging to the producer', async () => {
      prisma.fulfilment_arrangements.findFirst.mockResolvedValue(
        null,
      );

      await expect(
        service.confirm('producer-user-1', 'arrangement-2'),
      ).rejects.toThrow(NotFoundException);

      // Verify that the arrangement lookup is restricted
      // to orders associated with the current producer.
      expect(
        prisma.fulfilment_arrangements.findFirst,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'arrangement-2',
            purchase_requests: {
              product_listings: {
                producer_id: 'producer-1',
              },
            },
          },
        }),
      );

      expect(
        prisma.purchase_requests.updateMany,
      ).not.toHaveBeenCalled();
    });

    it('should reject confirmation of a non-pending arrangement', async () => {
      // A declined arrangement cannot be confirmed directly.
      prisma.fulfilment_arrangements.findFirst.mockResolvedValue({
        ...arrangement,
        status: 'DECLINED',
      });

      await expect(
        service.confirm('producer-user-1', 'arrangement-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject confirmation of a cancelled order', async () => {
      prisma.fulfilment_arrangements.findFirst.mockResolvedValue({
        ...arrangement,
        purchase_requests: {
          ...purchaseRequest,
          status: 'CANCELLED',
        },
      });

      await expect(
        service.confirm('producer-user-1', 'arrangement-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject confirmation when the order status has changed', async () => {
      // Simulate a failed conditional purchase request update.
      prisma.purchase_requests.updateMany.mockResolvedValue({
        count: 0,
      });

      await expect(
        service.confirm('producer-user-1', 'arrangement-1'),
      ).rejects.toThrow(ConflictException);

      expect(
        prisma.fulfilment_arrangements.updateMany,
      ).not.toHaveBeenCalled();
    });

    it('should reject confirmation when the arrangement has changed', async () => {
      // Simulate an arrangement that no longer matches
      // the expected status or modification timestamp.
      prisma.fulfilment_arrangements.updateMany.mockResolvedValue({
        count: 0,
      });

      await expect(
        service.confirm('producer-user-1', 'arrangement-1'),
      ).rejects.toThrow(ConflictException);
    });
  });

  // Test producer rejection of a pending arrangement.
  describe('decline', () => {
    it('should decline an arrangement without changing the order status', async () => {
      const declinedArrangement = {
        ...arrangement,
        status: 'DECLINED',
      };

      prisma.fulfilment_arrangements.findUnique.mockResolvedValue(
        declinedArrangement,
      );

      const result = await service.decline(
        'producer-user-1',
        'arrangement-1',
      );

      // Declining an arrangement does not cancel the purchase request.
      // Only its modification timestamp is updated.
      expect(
        prisma.purchase_requests.updateMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            updated_at: expect.any(Date),
          },
        }),
      );

      // The restaurant can revise the arrangement after it is declined.
      expect(
        prisma.fulfilment_arrangements.updateMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'DECLINED',
          }),
        }),
      );

      expect(result).toEqual(declinedArrangement);
    });

    it('should reject declining a non-pending arrangement', async () => {
      prisma.fulfilment_arrangements.findFirst.mockResolvedValue({
        ...arrangement,
        status: 'CONFIRMED',
      });

      await expect(
        service.decline('producer-user-1', 'arrangement-1'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // Test alternative fulfilment proposals submitted by producers.
  describe('counterproposal', () => {
    it('should save an alternative proposal without overwriting the original', async () => {
      const counterproposedArrangement = {
        ...arrangement,
        counter_method: 'PICKUP',
        counter_pickup_point: 'Green Harvest Farm',
        status: 'COUNTERPROPOSED',
      };

      prisma.fulfilment_arrangements.findUnique.mockResolvedValue(
        counterproposedArrangement,
      );

      const result = await service.counterproposal(
        'producer-user-1',
        'arrangement-1',
        pickupDto,
      );

      // Store alternative details in separate counterproposal fields
      // to preserve the restaurant's original proposal.
      expect(
        prisma.fulfilment_arrangements.updateMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            counter_method: 'PICKUP',
            counter_delivery_address: null,
            counter_pickup_point: 'Green Harvest Farm',
            counter_preferred_date: new Date('2026-12-03'),
            counter_preferred_time: new Date(
              '1970-01-01T14:00:00.000Z',
            ),
            counter_message: 'Pickup is more convenient.',
            status: 'COUNTERPROPOSED',
            updated_at: expect.any(Date),
          },
        }),
      );

      // The purchase request remains ACCEPTED while
      // the restaurant considers the counterproposal.
      expect(
        prisma.purchase_requests.updateMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            updated_at: expect.any(Date),
          },
        }),
      );

      expect(result).toEqual(counterproposedArrangement);
    });

    it('should reject a counterproposal for a non-pending arrangement', async () => {
      prisma.fulfilment_arrangements.findFirst.mockResolvedValue({
        ...arrangement,
        status: 'CONFIRMED',
      });

      await expect(
        service.counterproposal(
          'producer-user-1',
          'arrangement-1',
          pickupDto,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject a counterproposal with a past date', async () => {
      // Counterproposals follow the same date validation rules
      // as original fulfilment proposals.
      await expect(
        service.counterproposal(
          'producer-user-1',
          'arrangement-1',
          {
            ...pickupDto,
            preferredDate: '2026-11-28',
          },
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // Test restaurant acceptance of a producer's counterproposal.
  describe('acceptCounterproposal', () => {
    beforeEach(() => {
      // Simulate an arrangement awaiting the restaurant's response.
      prisma.fulfilment_arrangements.findFirst.mockResolvedValue({
        ...arrangement,
        status: 'COUNTERPROPOSED',
      });
    });

    it('should confirm the counterproposal and arrange the order', async () => {
      const confirmedArrangement = {
        ...arrangement,
        status: 'CONFIRMED',
      };

      prisma.fulfilment_arrangements.findUnique.mockResolvedValue(
        confirmedArrangement,
      );

      const result = await service.acceptCounterproposal(
        'restaurant-user-1',
        'arrangement-1',
      );

      // Acceptance of the alternative proposal finalizes
      // the fulfilment agreement between both parties.
      expect(
        prisma.purchase_requests.updateMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'ARRANGED',
          }),
        }),
      );

      expect(
        prisma.fulfilment_arrangements.updateMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'CONFIRMED',
          }),
        }),
      );

      expect(result).toEqual(confirmedArrangement);
    });

    it('should reject acceptance without an active counterproposal', async () => {
      // Restore the original pending arrangement to simulate
      // the absence of an active counterproposal.
      prisma.fulfilment_arrangements.findFirst.mockResolvedValue(
        arrangement,
      );

      await expect(
        service.acceptCounterproposal(
          'restaurant-user-1',
          'arrangement-1',
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('should reject a counterproposal belonging to another restaurant', async () => {
      prisma.fulfilment_arrangements.findFirst.mockResolvedValue(
        null,
      );

      await expect(
        service.acceptCounterproposal(
          'restaurant-user-1',
          'arrangement-2',
        ),
      ).rejects.toThrow(NotFoundException);

      // Verify that the counterproposal lookup is restricted
      // to purchase requests owned by the current restaurant.
      expect(
        prisma.fulfilment_arrangements.findFirst,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'arrangement-2',
            purchase_requests: {
              restaurant_id: 'restaurant-1',
            },
          },
        }),
      );

      expect(
        prisma.purchase_requests.updateMany,
      ).not.toHaveBeenCalled();
    });
  });

  // Test restaurant rejection of an alternative fulfilment proposal.
  describe('declineCounterproposal', () => {
    it('should decline the counterproposal and keep the order accepted', async () => {
      prisma.fulfilment_arrangements.findFirst.mockResolvedValue({
        ...arrangement,
        status: 'COUNTERPROPOSED',
      });

      const declinedArrangement = {
        ...arrangement,
        status: 'DECLINED',
      };

      prisma.fulfilment_arrangements.findUnique.mockResolvedValue(
        declinedArrangement,
      );

      const result = await service.declineCounterproposal(
        'restaurant-user-1',
        'arrangement-1',
      );

      // Rejecting a counterproposal does not cancel the order.
      // The purchase request remains ACCEPTED.
      expect(
        prisma.purchase_requests.updateMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'ACCEPTED',
          }),
        }),
      );

      // Mark the arrangement as declined so it can be revised.
      expect(
        prisma.fulfilment_arrangements.updateMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'DECLINED',
          }),
        }),
      );

      expect(result).toEqual(declinedArrangement);
    });
  });

  // Test restaurant revision of previously declined arrangements.
  describe('revise', () => {
    it('should revise a declined arrangement and clear the old counterproposal', async () => {
      prisma.fulfilment_arrangements.findFirst.mockResolvedValue({
        ...arrangement,
        status: 'DECLINED',
      });

      const revisedArrangement = {
        ...arrangement,
        method: 'PICKUP',
        status: 'PENDING',
      };

      prisma.fulfilment_arrangements.findUnique.mockResolvedValue(
        revisedArrangement,
      );

      const result = await service.revise(
        'restaurant-user-1',
        'arrangement-1',
        pickupDto,
      );

      // Replace the original proposal with the revised details,
      // clear previous counterproposal fields and return the
      // arrangement to PENDING for producer review.
      expect(
        prisma.fulfilment_arrangements.updateMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            method: 'PICKUP',
            delivery_address: null,
            pickup_point: 'Green Harvest Farm',
            preferred_date: new Date('2026-12-03'),
            preferred_time: new Date(
              '1970-01-01T14:00:00.000Z',
            ),
            counter_method: null,
            counter_delivery_address: null,
            counter_pickup_point: null,
            counter_preferred_date: null,
            counter_preferred_time: null,
            counter_message: null,
            status: 'PENDING',
          }),
        }),
      );

      expect(result).toEqual(revisedArrangement);
    });

    it('should reject revision of a pending arrangement', async () => {
      // Only declined arrangements are eligible for revision.
      await expect(
        service.revise(
          'restaurant-user-1',
          'arrangement-1',
          pickupDto,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('should reject revision of an arrangement for a cancelled order', async () => {
      // A declined arrangement cannot be revised if the
      // associated purchase request is no longer accepted.
      prisma.fulfilment_arrangements.findFirst.mockResolvedValue({
        ...arrangement,
        status: 'DECLINED',
        purchase_requests: {
          ...purchaseRequest,
          status: 'CANCELLED',
        },
      });

      await expect(
        service.revise(
          'restaurant-user-1',
          'arrangement-1',
          pickupDto,
        ),
      ).rejects.toThrow(ConflictException);
    });
  });
});

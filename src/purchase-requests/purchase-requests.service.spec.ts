
import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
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
import { PurchaseRequestsService } from './purchase-requests.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreatePurchaseRequestDto } from './dto/create-purchase-request.dto.js';

describe('PurchaseRequestsService', () => {
  let service: PurchaseRequestsService;

  // Mock Prisma methods to isolate purchase request business logic
  // from the actual PostgreSQL database.
  const prisma = {
    restaurant_profiles: {
      findUnique: vi.fn(),
    },
    producer_profiles: {
      findUnique: vi.fn(),
    },
    product_listings: {
      findFirst: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    purchase_requests: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
    fulfilment_arrangements: {
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  };

  // Sample profiles representing the parties involved in an order.
  const restaurant = {
    id: 'restaurant-1',
    user_id: 'restaurant-user-1',
    restaurant_name: 'Olive Restaurant',
  };

  const producer = {
    id: 'producer-1',
    user_id: 'producer-user-1',
    business_name: 'Green Harvest Farm',
  };

  // Simulate Prisma Decimal values used for product quantities.
  const availableQuantity = {
    toNumber: () => 100,
  };

  const requestedQuantity = {
    toNumber: () => 20,
  };

  const unitPrice = {
    toNumber: () => 2.80,
  };

  // Sample active product with sufficient stock
  // and a valid availability period.
  const product = {
    id: 'product-1',
    producer_id: 'producer-1',
    name: 'Fresh Tomatoes',
    price: unitPrice,
    available_quantity: availableQuantity,
    available_from: new Date('2026-11-01'),
    available_until: new Date('2026-12-31'),
    is_active: true,
    is_hidden: false,
  };

  // Sample purchase request awaiting producer approval.
  const purchaseRequest = {
    id: 'request-1',
    restaurant_id: 'restaurant-1',
    product_listing_id: 'product-1',
    requested_quantity: requestedQuantity,
    unit_price: unitPrice,
    status: 'SUBMITTED',
    fulfilment_arrangements: null,
  };

  // Sample input submitted by a restaurant.
  const createDto: CreatePurchaseRequestDto = {
    productListingId: 'product-1',
    requestedQuantity: 20,
  };

  beforeEach(async () => {
    // Reset mock implementations and call history between tests.
    vi.resetAllMocks();

    // Fix the system date so availability tests remain
    // independent of the actual execution date.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-29T09:00:00.000Z'));

    // Provide valid profiles, product and purchase request by default.
    prisma.restaurant_profiles.findUnique.mockResolvedValue(
      restaurant,
    );

    prisma.producer_profiles.findUnique.mockResolvedValue(
      producer,
    );

    prisma.product_listings.findFirst.mockResolvedValue(product);

    prisma.purchase_requests.findFirst.mockResolvedValue(
      purchaseRequest,
    );

    // A count of one represents a successful conditional update.
    prisma.purchase_requests.updateMany.mockResolvedValue({
      count: 1,
    });

    prisma.product_listings.updateMany.mockResolvedValue({
      count: 1,
    });

    prisma.fulfilment_arrangements.updateMany.mockResolvedValue({
      count: 1,
    });

    // Execute transaction callbacks using the mocked Prisma client.
    // No actual database transactions are performed.
    prisma.$transaction.mockImplementation(
      async (callback: (tx: typeof prisma) => Promise<unknown>) =>
        callback(prisma),
    );

    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          PurchaseRequestsService,
          {
            provide: PrismaService,
            useValue: prisma,
          },
        ],
      }).compile();

    service = module.get<PurchaseRequestsService>(
      PurchaseRequestsService,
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

  // Test purchase request creation and product availability validation.
  describe('create', () => {
    it('should create a submitted purchase request', async () => {
      prisma.purchase_requests.create.mockResolvedValue(
        purchaseRequest,
      );

      const result = await service.create(
        'restaurant-user-1',
        createDto,
      );

      // Verify that only active and visible products can be requested.
      expect(
        prisma.product_listings.findFirst,
      ).toHaveBeenCalledWith({
        where: {
          id: 'product-1',
          is_active: true,
          is_hidden: false,
        },
      });

      // Store the current product price in the purchase request
      // so later listing price changes do not alter the order price.
      expect(
        prisma.purchase_requests.create,
      ).toHaveBeenCalledWith({
        data: {
          restaurant_id: 'restaurant-1',
          product_listing_id: 'product-1',
          requested_quantity: 20,
          unit_price: unitPrice,
          status: 'SUBMITTED',
        },
      });

      // Stock is deducted only when the producer accepts the request.
      expect(
        prisma.product_listings.updateMany,
      ).not.toHaveBeenCalled();

      expect(
        prisma.product_listings.update,
      ).not.toHaveBeenCalled();

      expect(result).toEqual(purchaseRequest);
    });

    it('should reject a user without a restaurant profile', async () => {
      prisma.restaurant_profiles.findUnique.mockResolvedValue(null);

      await expect(
        service.create('unknown-user', createDto),
      ).rejects.toThrow(NotFoundException);

      expect(
        prisma.purchase_requests.create,
      ).not.toHaveBeenCalled();
    });

    it('should reject a nonexistent or unavailable product', async () => {
      prisma.product_listings.findFirst.mockResolvedValue(null);

      await expect(
        service.create('restaurant-user-1', createDto),
      ).rejects.toThrow(NotFoundException);

      expect(
        prisma.purchase_requests.create,
      ).not.toHaveBeenCalled();
    });

    it('should reject a requested quantity of zero', async () => {
      await expect(
        service.create('restaurant-user-1', {
          ...createDto,
          requestedQuantity: 0,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.purchase_requests.create,
      ).not.toHaveBeenCalled();
    });

    it('should reject a negative requested quantity', async () => {
      await expect(
        service.create('restaurant-user-1', {
          ...createDto,
          requestedQuantity: -10,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.purchase_requests.create,
      ).not.toHaveBeenCalled();
    });

    it('should reject a quantity exceeding available stock', async () => {
      await expect(
        service.create('restaurant-user-1', {
          ...createDto,
          requestedQuantity: 101,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.purchase_requests.create,
      ).not.toHaveBeenCalled();
    });

    it('should allow a quantity equal to the available stock', async () => {
      // Verify the upper boundary of the permitted quantity.
      const fullStockRequest = {
        ...purchaseRequest,
        requested_quantity: availableQuantity,
      };

      prisma.purchase_requests.create.mockResolvedValue(
        fullStockRequest,
      );

      const result = await service.create(
        'restaurant-user-1',
        {
          ...createDto,
          requestedQuantity: 100,
        },
      );

      expect(
        prisma.purchase_requests.create,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            requested_quantity: 100,
          }),
        }),
      );

      expect(result).toEqual(fullStockRequest);
    });

    it('should reject a product whose availability has expired', async () => {
      prisma.product_listings.findFirst.mockResolvedValue({
        ...product,
        available_until: new Date('2026-11-28'),
      });

      await expect(
        service.create('restaurant-user-1', createDto),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.purchase_requests.create,
      ).not.toHaveBeenCalled();
    });

    it('should reject a product that is not yet available', async () => {
      prisma.product_listings.findFirst.mockResolvedValue({
        ...product,
        available_from: new Date('2026-12-01'),
      });

      await expect(
        service.create('restaurant-user-1', createDto),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.purchase_requests.create,
      ).not.toHaveBeenCalled();
    });
  });

  // Test restaurant cancellation and inventory restoration.
  describe('cancel', () => {
    it('should cancel a submitted request without restoring stock', async () => {
      const cancelledRequest = {
        ...purchaseRequest,
        status: 'CANCELLED',
      };

      prisma.purchase_requests.findUnique.mockResolvedValue(
        cancelledRequest,
      );

      const result = await service.cancel(
        'restaurant-user-1',
        'request-1',
      );

      // Cancellation is restricted to the restaurant owning the request.
      expect(
        prisma.purchase_requests.findFirst,
      ).toHaveBeenCalledWith({
        where: {
          id: 'request-1',
          restaurant_id: 'restaurant-1',
        },
        include: {
          fulfilment_arrangements: true,
        },
      });

      expect(
        prisma.purchase_requests.updateMany,
      ).toHaveBeenCalledWith({
        where: {
          id: 'request-1',
          restaurant_id: 'restaurant-1',
          status: 'SUBMITTED',
        },
        data: {
          status: 'CANCELLED',
          updated_at: expect.any(Date),
        },
      });

      // Submitted requests have not reserved inventory.
      expect(
        prisma.product_listings.update,
      ).not.toHaveBeenCalled();

      expect(result).toEqual(cancelledRequest);
    });

    it('should cancel an accepted request and restore reserved stock', async () => {
      prisma.purchase_requests.findFirst.mockResolvedValue({
        ...purchaseRequest,
        status: 'ACCEPTED',
        fulfilment_arrangements: {
          status: 'PENDING',
        },
      });

      const cancelledRequest = {
        ...purchaseRequest,
        status: 'CANCELLED',
      };

      prisma.purchase_requests.findUnique.mockResolvedValue(
        cancelledRequest,
      );

      const result = await service.cancel(
        'restaurant-user-1',
        'request-1',
      );

      expect(
        prisma.purchase_requests.updateMany,
      ).toHaveBeenCalledWith({
        where: {
          id: 'request-1',
          restaurant_id: 'restaurant-1',
          status: 'ACCEPTED',
        },
        data: {
          status: 'CANCELLED',
          updated_at: expect.any(Date),
        },
      });

      // Restore the quantity previously deducted during acceptance.
      expect(
        prisma.product_listings.update,
      ).toHaveBeenCalledWith({
        where: {
          id: 'product-1',
        },
        data: {
          available_quantity: {
            increment: requestedQuantity,
          },
        },
      });

      // Cancel any unfinished fulfilment negotiations
      // associated with the cancelled purchase request.
      expect(
        prisma.fulfilment_arrangements.updateMany,
      ).toHaveBeenCalledWith({
        where: {
          purchase_request_id: 'request-1',
          status: {
            in: [
              'PENDING',
              'DECLINED',
              'COUNTERPROPOSED',
            ],
          },
        },
        data: {
          status: 'CANCELLED',
          updated_at: expect.any(Date),
        },
      });

      expect(result).toEqual(cancelledRequest);
    });

    it('should reject cancellation without a restaurant profile', async () => {
      prisma.restaurant_profiles.findUnique.mockResolvedValue(null);

      await expect(
        service.cancel('unknown-user', 'request-1'),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should reject a missing or inaccessible purchase request', async () => {
      prisma.purchase_requests.findFirst.mockResolvedValue(null);

      await expect(
        service.cancel('restaurant-user-1', 'unknown-request'),
      ).rejects.toThrow(NotFoundException);

      expect(
        prisma.purchase_requests.updateMany,
      ).not.toHaveBeenCalled();
    });

    it('should reject cancellation of a completed request', async () => {
      prisma.purchase_requests.findFirst.mockResolvedValue({
        ...purchaseRequest,
        status: 'COMPLETED',
      });

      await expect(
        service.cancel('restaurant-user-1', 'request-1'),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.purchase_requests.updateMany,
      ).not.toHaveBeenCalled();

      expect(
        prisma.product_listings.update,
      ).not.toHaveBeenCalled();
    });

    it('should reject cancellation with confirmed fulfilment', async () => {
      // Use an accepted request to test the confirmed
      // arrangement restriction independently of order status.
      prisma.purchase_requests.findFirst.mockResolvedValue({
        ...purchaseRequest,
        status: 'ACCEPTED',
        fulfilment_arrangements: {
          status: 'CONFIRMED',
        },
      });

      await expect(
        service.cancel('restaurant-user-1', 'request-1'),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.purchase_requests.updateMany,
      ).not.toHaveBeenCalled();

      expect(
        prisma.product_listings.update,
      ).not.toHaveBeenCalled();
    });

    it('should reject cancellation when the order status has changed', async () => {
      prisma.purchase_requests.findFirst.mockResolvedValue({
        ...purchaseRequest,
        status: 'ACCEPTED',
      });

      // Simulate a failed conditional update caused by
      // a purchase request no longer matching its expected status.
      prisma.purchase_requests.updateMany.mockResolvedValue({
        count: 0,
      });

      await expect(
        service.cancel('restaurant-user-1', 'request-1'),
      ).rejects.toThrow(BadRequestException);

      // Inventory must not be restored after a failed cancellation.
      expect(
        prisma.product_listings.update,
      ).not.toHaveBeenCalled();

      expect(
        prisma.fulfilment_arrangements.updateMany,
      ).not.toHaveBeenCalled();
    });
  });

  // Test producer acceptance and inventory deduction.
  describe('accept', () => {
    it('should accept a submitted request and deduct the requested stock', async () => {
      const acceptedRequest = {
        ...purchaseRequest,
        status: 'ACCEPTED',
      };

      prisma.purchase_requests.findUnique.mockResolvedValue(
        acceptedRequest,
      );

      const result = await service.accept(
        'producer-user-1',
        'request-1',
      );

      // Verify that the producer can access only requests
      // associated with their own product listings.
      expect(
        prisma.purchase_requests.findFirst,
      ).toHaveBeenCalledWith({
        where: {
          id: 'request-1',
          product_listings: {
            producer_id: 'producer-1',
          },
        },
      });

      expect(
        prisma.purchase_requests.updateMany,
      ).toHaveBeenCalledWith({
        where: {
          id: 'request-1',
          status: 'SUBMITTED',
          product_listings: {
            producer_id: 'producer-1',
          },
        },
        data: {
          status: 'ACCEPTED',
          updated_at: expect.any(Date),
        },
      });

      // Deduct stock only when the product still has
      // sufficient available quantity.
      expect(
        prisma.product_listings.updateMany,
      ).toHaveBeenCalledWith({
        where: {
          id: 'product-1',
          producer_id: 'producer-1',
          available_quantity: {
            gte: requestedQuantity,
          },
        },
        data: {
          available_quantity: {
            decrement: requestedQuantity,
          },
        },
      });

      // Verify that the order is updated before inventory,
      // matching the service's intended locking order.
      expect(
        prisma.purchase_requests.updateMany.mock
          .invocationCallOrder[0],
      ).toBeLessThan(
        prisma.product_listings.updateMany.mock
          .invocationCallOrder[0],
      );

      expect(prisma.$transaction).toHaveBeenCalledOnce();

      expect(result).toEqual(acceptedRequest);
    });

    it('should reject acceptance without a producer profile', async () => {
      prisma.producer_profiles.findUnique.mockResolvedValue(null);

      await expect(
        service.accept('unknown-user', 'request-1'),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should reject a missing or inaccessible purchase request', async () => {
      prisma.purchase_requests.findFirst.mockResolvedValue(null);

      await expect(
        service.accept('producer-user-1', 'unknown-request'),
      ).rejects.toThrow(NotFoundException);

      expect(
        prisma.purchase_requests.updateMany,
      ).not.toHaveBeenCalled();
    });

    it('should reject acceptance of an already accepted request', async () => {
      // Prevent repeated acceptance and duplicate stock deduction.
      prisma.purchase_requests.findFirst.mockResolvedValue({
        ...purchaseRequest,
        status: 'ACCEPTED',
      });

      await expect(
        service.accept('producer-user-1', 'request-1'),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.purchase_requests.updateMany,
      ).not.toHaveBeenCalled();

      expect(
        prisma.product_listings.updateMany,
      ).not.toHaveBeenCalled();
    });

    it('should reject acceptance when the order status has changed', async () => {
      prisma.purchase_requests.updateMany.mockResolvedValue({
        count: 0,
      });

      await expect(
        service.accept('producer-user-1', 'request-1'),
      ).rejects.toThrow(BadRequestException);

      // A failed order update must prevent inventory deduction.
      expect(
        prisma.product_listings.updateMany,
      ).not.toHaveBeenCalled();
    });

    it('should reject acceptance when available stock is insufficient', async () => {
      // Simulate stock becoming insufficient after the
      // restaurant originally submitted its purchase request.
      prisma.product_listings.updateMany.mockResolvedValue({
        count: 0,
      });

      await expect(
        service.accept('producer-user-1', 'request-1'),
      ).rejects.toThrow(
        'Insufficient available quantity to accept this request.',
      );

      // The service must not return a successful acceptance result.
      // Actual transaction rollback requires an integration test.
      expect(
        prisma.purchase_requests.findUnique,
      ).not.toHaveBeenCalled();
    });
  });

  // Test producer rejection of pending purchase requests.
  describe('reject', () => {
    it('should reject a submitted request without changing stock', async () => {
      const rejectedRequest = {
        ...purchaseRequest,
        status: 'REJECTED',
      };

      prisma.purchase_requests.findUnique.mockResolvedValue(
        rejectedRequest,
      );

      const result = await service.reject(
        'producer-user-1',
        'request-1',
      );

      // Restrict rejection to submitted requests belonging
      // to the current producer.
      expect(
        prisma.purchase_requests.updateMany,
      ).toHaveBeenCalledWith({
        where: {
          id: 'request-1',
          status: 'SUBMITTED',
          product_listings: {
            producer_id: 'producer-1',
          },
        },
        data: {
          status: 'REJECTED',
          updated_at: expect.any(Date),
        },
      });

      // Rejection does not affect inventory because
      // the request has not yet been accepted.
      expect(
        prisma.product_listings.update,
      ).not.toHaveBeenCalled();

      expect(
        prisma.product_listings.updateMany,
      ).not.toHaveBeenCalled();

      expect(result).toEqual(rejectedRequest);
    });

    it('should reject an operation without a producer profile', async () => {
      prisma.producer_profiles.findUnique.mockResolvedValue(null);

      await expect(
        service.reject('unknown-user', 'request-1'),
      ).rejects.toThrow(NotFoundException);

      expect(
        prisma.purchase_requests.findFirst,
      ).not.toHaveBeenCalled();
    });

    it('should reject a missing or inaccessible purchase request', async () => {
      prisma.purchase_requests.findFirst.mockResolvedValue(null);

      await expect(
        service.reject('producer-user-1', 'unknown-request'),
      ).rejects.toThrow(NotFoundException);

      expect(
        prisma.purchase_requests.updateMany,
      ).not.toHaveBeenCalled();
    });

    it('should prevent rejection of an accepted request', async () => {
      prisma.purchase_requests.findFirst.mockResolvedValue({
        ...purchaseRequest,
        status: 'ACCEPTED',
      });

      await expect(
        service.reject('producer-user-1', 'request-1'),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.purchase_requests.updateMany,
      ).not.toHaveBeenCalled();
    });

    it('should reject the operation when the order status has changed', async () => {
      prisma.purchase_requests.updateMany.mockResolvedValue({
        count: 0,
      });

      await expect(
        service.reject('producer-user-1', 'request-1'),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.purchase_requests.findUnique,
      ).not.toHaveBeenCalled();
    });
  });

  // Test restaurant confirmation of order completion.
  describe('complete', () => {
    beforeEach(() => {
      // Completion requires an arranged purchase request
      // with a confirmed fulfilment arrangement.
      prisma.purchase_requests.findFirst.mockResolvedValue({
        ...purchaseRequest,
        status: 'ARRANGED',
        fulfilment_arrangements: {
          status: 'CONFIRMED',
        },
      });
    });

    it('should complete an arranged order with confirmed fulfilment', async () => {
      const completedRequest = {
        ...purchaseRequest,
        status: 'COMPLETED',
      };

      prisma.purchase_requests.findUnique.mockResolvedValue(
        completedRequest,
      );

      const result = await service.complete(
        'restaurant-user-1',
        'request-1',
      );

      // Verify that the restaurant owns the order being completed.
      expect(
        prisma.purchase_requests.findFirst,
      ).toHaveBeenCalledWith({
        where: {
          id: 'request-1',
          restaurant_id: 'restaurant-1',
        },
        include: {
          fulfilment_arrangements: true,
        },
      });

      expect(
        prisma.purchase_requests.updateMany,
      ).toHaveBeenCalledWith({
        where: {
          id: 'request-1',
          restaurant_id: 'restaurant-1',
          status: 'ARRANGED',
        },
        data: {
          status: 'COMPLETED',
          updated_at: expect.any(Date),
        },
      });

      // Inventory was already deducted during acceptance.
      // Completion must not change the available quantity again.
      expect(
        prisma.product_listings.update,
      ).not.toHaveBeenCalled();

      expect(
        prisma.product_listings.updateMany,
      ).not.toHaveBeenCalled();

      expect(result).toEqual(completedRequest);
    });

    it('should reject completion without a restaurant profile', async () => {
      prisma.restaurant_profiles.findUnique.mockResolvedValue(null);

      await expect(
        service.complete('unknown-user', 'request-1'),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should reject a missing or inaccessible purchase request', async () => {
      prisma.purchase_requests.findFirst.mockResolvedValue(null);

      await expect(
        service.complete('restaurant-user-1', 'unknown-request'),
      ).rejects.toThrow(NotFoundException);

      expect(
        prisma.purchase_requests.updateMany,
      ).not.toHaveBeenCalled();
    });

    it('should reject completion of an accepted but unarranged order', async () => {
      prisma.purchase_requests.findFirst.mockResolvedValue({
        ...purchaseRequest,
        status: 'ACCEPTED',
      });

      await expect(
        service.complete('restaurant-user-1', 'request-1'),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.purchase_requests.updateMany,
      ).not.toHaveBeenCalled();
    });

    it('should reject completion without a confirmed arrangement', async () => {
      prisma.purchase_requests.findFirst.mockResolvedValue({
        ...purchaseRequest,
        status: 'ARRANGED',
        fulfilment_arrangements: {
          status: 'PENDING',
        },
      });

      await expect(
        service.complete('restaurant-user-1', 'request-1'),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.purchase_requests.updateMany,
      ).not.toHaveBeenCalled();
    });

    it('should reject completion when the arrangement is missing', async () => {
      prisma.purchase_requests.findFirst.mockResolvedValue({
        ...purchaseRequest,
        status: 'ARRANGED',
        fulfilment_arrangements: null,
      });

      await expect(
        service.complete('restaurant-user-1', 'request-1'),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.purchase_requests.updateMany,
      ).not.toHaveBeenCalled();
    });

    it('should reject completion when the order status has changed', async () => {
      prisma.purchase_requests.updateMany.mockResolvedValue({
        count: 0,
      });

      await expect(
        service.complete('restaurant-user-1', 'request-1'),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.purchase_requests.findUnique,
      ).not.toHaveBeenCalled();
    });
  });

  // Test retrieval of the restaurant's purchase request history.
  describe('findMine', () => {
    it('should return requests belonging to the current restaurant', async () => {
      prisma.purchase_requests.findMany.mockResolvedValue([
        purchaseRequest,
      ]);

      const result = await service.findMine(
        'restaurant-user-1',
      );

      // Include product, producer and fulfilment information
      // required by the restaurant's order management interface.
      expect(
        prisma.purchase_requests.findMany,
      ).toHaveBeenCalledWith({
        where: {
          restaurant_id: 'restaurant-1',
        },
        include: {
          product_listings: {
            select: {
              id: true,
              name: true,
              unit: true,
              producer_profiles: {
                select: {
                  business_name: true,
                  city: true,
                },
              },
            },
          },
          fulfilment_arrangements: true,
        },
        orderBy: {
          created_at: 'desc',
        },
      });

      expect(result).toEqual([purchaseRequest]);
    });

    it('should return an empty array when the restaurant has no requests', async () => {
      prisma.purchase_requests.findMany.mockResolvedValue([]);

      const result = await service.findMine(
        'restaurant-user-1',
      );

      expect(result).toEqual([]);
    });

    it('should reject a user without a restaurant profile', async () => {
      prisma.restaurant_profiles.findUnique.mockResolvedValue(null);

      await expect(
        service.findMine('unknown-user'),
      ).rejects.toThrow(NotFoundException);

      expect(
        prisma.purchase_requests.findMany,
      ).not.toHaveBeenCalled();
    });
  });

  // Test retrieval of incoming purchase requests for a producer.
  describe('findReceived', () => {
    it('should return requests associated with the producer listings', async () => {
      prisma.purchase_requests.findMany.mockResolvedValue([
        purchaseRequest,
      ]);

      const result = await service.findReceived(
        'producer-user-1',
      );

      // Restrict results to the current producer and include
      // product and restaurant information for incoming orders.
      expect(
        prisma.purchase_requests.findMany,
      ).toHaveBeenCalledWith({
        where: {
          product_listings: {
            producer_id: 'producer-1',
          },
        },
        include: {
          product_listings: {
            select: {
              id: true,
              name: true,
              unit: true,
            },
          },
          restaurant_profiles: {
            select: {
              restaurant_name: true,
              city: true,
            },
          },
        },
        orderBy: {
          created_at: 'desc',
        },
      });

      expect(result).toEqual([purchaseRequest]);
    });

    it('should return an empty array when the producer has no incoming requests', async () => {
      prisma.purchase_requests.findMany.mockResolvedValue([]);

      const result = await service.findReceived(
        'producer-user-1',
      );

      expect(result).toEqual([]);
    });

    it('should reject a user without a producer profile', async () => {
      prisma.producer_profiles.findUnique.mockResolvedValue(null);

      await expect(
        service.findReceived('unknown-user'),
      ).rejects.toThrow(NotFoundException);

      expect(
        prisma.purchase_requests.findMany,
      ).not.toHaveBeenCalled();
    });
  });
});

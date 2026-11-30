
import { Test, TestingModule } from '@nestjs/testing';
import {
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import { FulfilmentArrangementsController } from './fulfilment-arrangements.controller.js';
import { FulfilmentArrangementsService } from './fulfilment-arrangements.service.js';
import { AuthService } from '../auth/auth.service.js';
import type { CreateFulfilmentArrangementDto } from './dto/create-fulfilment-arrangement.dto.js';
import type { CreateCounterproposalDto } from './dto/create-counterproposal.dto.js';

describe('FulfilmentArrangementsController', () => {
  let controller: FulfilmentArrangementsController;

  // Mock fulfilment service methods to isolate controller
  // behaviour from business logic and database operations.
  const fulfilmentService = {
    create: vi.fn(),
    findByRequest: vi.fn(),
    confirm: vi.fn(),
    decline: vi.fn(),
    counterproposal: vi.fn(),
    acceptCounterproposal: vi.fn(),
    declineCounterproposal: vi.fn(),
    revise: vi.fn(),
  };

  // Mock authentication without generating or verifying real JWTs.
  const authService = {
    getCurrentUser: vi.fn(),
  };

  // Sample accounts representing the three registered user roles.
  const restaurant = {
    id: 'restaurant-user-1',
    role: 'RESTAURANT',
  };

  const producer = {
    id: 'producer-user-1',
    role: 'PRODUCER',
  };

  const admin = {
    id: 'admin-user-1',
    role: 'ADMIN',
  };

  // Simulate a request containing an authentication cookie.
  const authenticatedRequest = {
    cookies: {
      rekolta_access_token: 'test-token',
    },
} as unknown as Request;

  // Simulate a request from an unauthenticated visitor.
  const guestRequest = {
    cookies: {},
  } as Request;

  // Sample pending arrangement returned by the mocked service.
  const arrangement = {
    id: 'arrangement-1',
    purchase_request_id: 'request-1',
    method: 'DELIVERY',
    status: 'PENDING',
  };

  // Sample original delivery proposal submitted by a restaurant.
  const deliveryDto: CreateFulfilmentArrangementDto = {
    purchaseRequestId: 'request-1',
    method: 'DELIVERY',
    deliveryAddress: '10 Main Street',
    preferredDate: '2026-12-02',
    preferredTime: '10:00',
  };

  // Sample pickup proposal used for counterproposals and revisions.
  const pickupDto: CreateCounterproposalDto = {
    method: 'PICKUP',
    pickupPoint: 'Green Harvest Farm',
    preferredDate: '2026-12-03',
    preferredTime: '14:00',
  };

  beforeEach(async () => {
    // Reset mock implementations and call history
    // to ensure that each test runs independently.
    vi.resetAllMocks();

    // Initialize the controller with mocked fulfilment
    // and authentication service dependencies.
    const module: TestingModule =
      await Test.createTestingModule({
        controllers: [FulfilmentArrangementsController],
        providers: [
          {
            provide: FulfilmentArrangementsService,
            useValue: fulfilmentService,
          },
          {
            provide: AuthService,
            useValue: authService,
          },
        ],
      }).compile();

    controller = module.get<FulfilmentArrangementsController>(
      FulfilmentArrangementsController,
    );
  });

  // Verify that the controller is initialized successfully.
  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  // Test the creation of a fulfilment arrangement by a restaurant.
  describe('create', () => {
    it('should allow a restaurant to create an arrangement', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);
      fulfilmentService.create.mockResolvedValue(arrangement);

      const result = await controller.create(
        authenticatedRequest,
        deliveryDto,
      );

      // Verify that the access token is extracted from the cookie.
      expect(authService.getCurrentUser).toHaveBeenCalledWith(
        'test-token',
      );

      // Forward the authenticated restaurant identity
      // and submitted proposal to the fulfilment service.
      expect(fulfilmentService.create).toHaveBeenCalledWith(
        restaurant.id,
        deliveryDto,
      );

      expect(result).toEqual(arrangement);
    });
  });

  // Test arrangement retrieval by restaurant and producer accounts.
  describe('findByRequest', () => {
    // Both roles can request arrangement details.
    // Ownership restrictions are enforced by the service.
    it.each([restaurant, producer])(
      'should allow a $role account to request arrangement details',
      async (user) => {
        authService.getCurrentUser.mockResolvedValue(user);

        fulfilmentService.findByRequest.mockResolvedValue(
          arrangement,
        );

        const result = await controller.findByRequest(
          authenticatedRequest,
          'request-1',
        );

        expect(
          fulfilmentService.findByRequest,
        ).toHaveBeenCalledWith(
          user.id,
          'request-1',
        );

        expect(result).toEqual(arrangement);
      },
    );
  });

  // Test producer confirmation of a fulfilment arrangement.
  describe('confirm', () => {
    it('should allow a producer to confirm an arrangement', async () => {
      authService.getCurrentUser.mockResolvedValue(producer);

      // Simulate the confirmed arrangement returned by the service.
      const confirmed = {
        ...arrangement,
        status: 'CONFIRMED',
      };

      fulfilmentService.confirm.mockResolvedValue(confirmed);

      const result = await controller.confirm(
        authenticatedRequest,
        'arrangement-1',
      );

      // Forward the producer identity and arrangement ID.
      expect(fulfilmentService.confirm).toHaveBeenCalledWith(
        producer.id,
        'arrangement-1',
      );

      expect(result).toEqual(confirmed);
    });
  });

  // Test producer rejection of a fulfilment arrangement.
  describe('decline', () => {
    it('should allow a producer to decline an arrangement', async () => {
      authService.getCurrentUser.mockResolvedValue(producer);

      const declined = {
        ...arrangement,
        status: 'DECLINED',
      };

      fulfilmentService.decline.mockResolvedValue(declined);

      const result = await controller.decline(
        authenticatedRequest,
        'arrangement-1',
      );

      expect(fulfilmentService.decline).toHaveBeenCalledWith(
        producer.id,
        'arrangement-1',
      );

      expect(result).toEqual(declined);
    });
  });

  // Test the submission of an alternative proposal by a producer.
  describe('counterproposal', () => {
    it('should allow a producer to suggest an alternative arrangement', async () => {
      authService.getCurrentUser.mockResolvedValue(producer);

      // Simulate an arrangement awaiting the restaurant's
      // response to an alternative pickup proposal.
      const counterproposed = {
        ...arrangement,
        counter_method: 'PICKUP',
        status: 'COUNTERPROPOSED',
      };

      fulfilmentService.counterproposal.mockResolvedValue(
        counterproposed,
      );

      const result = await controller.counterproposal(
        authenticatedRequest,
        'arrangement-1',
        pickupDto,
      );

      // Verify that the alternative proposal and associated
      // identifiers are forwarded correctly to the service.
      expect(
        fulfilmentService.counterproposal,
      ).toHaveBeenCalledWith(
        producer.id,
        'arrangement-1',
        pickupDto,
      );

      expect(result).toEqual(counterproposed);
    });
  });

  // Test restaurant acceptance of a producer's counterproposal.
  describe('acceptCounterproposal', () => {
    it('should allow a restaurant to accept a counterproposal', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      const confirmed = {
        ...arrangement,
        status: 'CONFIRMED',
      };

      fulfilmentService.acceptCounterproposal.mockResolvedValue(
        confirmed,
      );

      const result = await controller.acceptCounterproposal(
        authenticatedRequest,
        'arrangement-1',
      );

      // The authenticated restaurant identity is required
      // for the service to enforce ownership restrictions.
      expect(
        fulfilmentService.acceptCounterproposal,
      ).toHaveBeenCalledWith(
        restaurant.id,
        'arrangement-1',
      );

      expect(result).toEqual(confirmed);
    });
  });

  // Test restaurant rejection of a producer's counterproposal.
  describe('declineCounterproposal', () => {
    it('should allow a restaurant to decline a counterproposal', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      const declined = {
        ...arrangement,
        status: 'DECLINED',
      };

      fulfilmentService.declineCounterproposal.mockResolvedValue(
        declined,
      );

      const result = await controller.declineCounterproposal(
        authenticatedRequest,
        'arrangement-1',
      );

      expect(
        fulfilmentService.declineCounterproposal,
      ).toHaveBeenCalledWith(
        restaurant.id,
        'arrangement-1',
      );

      expect(result).toEqual(declined);
    });
  });

  // Test restaurant revision of a fulfilment arrangement.
  describe('revise', () => {
    it('should allow a restaurant to revise an arrangement', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      // Simulate a revised proposal awaiting producer review.
      const revised = {
        ...arrangement,
        method: 'PICKUP',
        status: 'PENDING',
      };

      fulfilmentService.revise.mockResolvedValue(revised);

      const result = await controller.revise(
        authenticatedRequest,
        'arrangement-1',
        pickupDto,
      );

      // Forward the revised proposal together with the
      // authenticated restaurant identity and arrangement ID.
      expect(fulfilmentService.revise).toHaveBeenCalledWith(
        restaurant.id,
        'arrangement-1',
        pickupDto,
      );

      expect(result).toEqual(revised);
    });
  });

  // Define controller operations and their required roles
  // for reusable authentication and authorization tests.
  // A null role means that both restaurants and producers
  // can access the operation after authentication.
  const endpoints = [
    {
      name: 'create',
      role: 'RESTAURANT',
      invoke: (request: Request) =>
        controller.create(request, deliveryDto),
      mock: fulfilmentService.create,
    },
    {
      name: 'findByRequest',
      role: null,
      invoke: (request: Request) =>
        controller.findByRequest(request, 'request-1'),
      mock: fulfilmentService.findByRequest,
    },
    {
      name: 'confirm',
      role: 'PRODUCER',
      invoke: (request: Request) =>
        controller.confirm(request, 'arrangement-1'),
      mock: fulfilmentService.confirm,
    },
    {
      name: 'decline',
      role: 'PRODUCER',
      invoke: (request: Request) =>
        controller.decline(request, 'arrangement-1'),
      mock: fulfilmentService.decline,
    },
    {
      name: 'counterproposal',
      role: 'PRODUCER',
      invoke: (request: Request) =>
        controller.counterproposal(
          request,
          'arrangement-1',
          pickupDto,
        ),
      mock: fulfilmentService.counterproposal,
    },
    {
      name: 'acceptCounterproposal',
      role: 'RESTAURANT',
      invoke: (request: Request) =>
        controller.acceptCounterproposal(
          request,
          'arrangement-1',
        ),
      mock: fulfilmentService.acceptCounterproposal,
    },
    {
      name: 'declineCounterproposal',
      role: 'RESTAURANT',
      invoke: (request: Request) =>
        controller.declineCounterproposal(
          request,
          'arrangement-1',
        ),
      mock: fulfilmentService.declineCounterproposal,
    },
    {
      name: 'revise',
      role: 'RESTAURANT',
      invoke: (request: Request) =>
        controller.revise(
          request,
          'arrangement-1',
          pickupDto,
        ),
      mock: fulfilmentService.revise,
    },
  ];

  // Test authentication requirements across all controller operations.
  describe('authentication', () => {
    // Parameterized tests execute the same authentication check
    // separately for each endpoint, avoiding duplicated test code.
    it.each(endpoints)(
      'should reject unauthenticated access to $name',
      async ({ invoke, mock }) => {
        await expect(
          invoke(guestRequest),
        ).rejects.toThrow(UnauthorizedException);

        // Requests without an access token must be rejected
        // before authentication or business logic is executed.
        expect(
          authService.getCurrentUser,
        ).not.toHaveBeenCalled();

        expect(mock).not.toHaveBeenCalled();
      },
    );

    it.each(endpoints)(
      'should reject an invalid access token for $name',
      async ({ invoke, mock }) => {
        // Simulate authentication failure for an invalid token.
        authService.getCurrentUser.mockRejectedValue(
          new UnauthorizedException('Invalid access token.'),
        );

        await expect(
          invoke(authenticatedRequest),
        ).rejects.toThrow(UnauthorizedException);

        // Failed authentication must prevent service execution.
        expect(mock).not.toHaveBeenCalled();
      },
    );
  });

  // Test role-based access control for fulfilment operations.
  describe('role restrictions', () => {
    // Administrators are not participants in fulfilment negotiations
    // and must not access these controller operations.
    it.each(endpoints)(
      'should prevent administrator access to $name',
      async ({ invoke, mock }) => {
        authService.getCurrentUser.mockResolvedValue(admin);

        await expect(
          invoke(authenticatedRequest),
        ).rejects.toThrow(ForbiddenException);

        expect(mock).not.toHaveBeenCalled();
      },
    );

    // Select restaurant-only operations and verify that
    // producers cannot execute them.
    it.each(
      endpoints.filter(
        (endpoint) => endpoint.role === 'RESTAURANT',
      ),
    )(
      'should prevent producer access to $name',
      async ({ invoke, mock }) => {
        authService.getCurrentUser.mockResolvedValue(producer);

        await expect(
          invoke(authenticatedRequest),
        ).rejects.toThrow(ForbiddenException);

        expect(mock).not.toHaveBeenCalled();
      },
    );

    // Select producer-only operations and verify that
    // restaurants cannot execute them.
    it.each(
      endpoints.filter(
        (endpoint) => endpoint.role === 'PRODUCER',
      ),
    )(
      'should prevent restaurant access to $name',
      async ({ invoke, mock }) => {
        authService.getCurrentUser.mockResolvedValue(restaurant);

        await expect(
          invoke(authenticatedRequest),
        ).rejects.toThrow(ForbiddenException);

        // Unauthorized operations must not reach the service.
        expect(mock).not.toHaveBeenCalled();
      },
    );
  });
});

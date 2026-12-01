
import { Test, TestingModule } from '@nestjs/testing';
import {
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import { PurchaseRequestsController } from './purchase-requests.controller.js';
import { PurchaseRequestsService } from './purchase-requests.service.js';
import { AuthService } from '../auth/auth.service.js';
import type { CreatePurchaseRequestDto } from './dto/create-purchase-request.dto.js';

describe('PurchaseRequestsController', () => {
  let controller: PurchaseRequestsController;

  // Mock purchase request service methods to isolate controller
  // behaviour from business logic and database operations.
  const purchaseRequestsService = {
    create: vi.fn(),
    findMine: vi.fn(),
    findReceived: vi.fn(),
    cancel: vi.fn(),
    accept: vi.fn(),
    reject: vi.fn(),
    complete: vi.fn(),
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
} as unknown as Request;

  // Sample purchase request returned by the mocked service.
  const purchaseRequest = {
    id: 'request-1',
    restaurant_id: 'restaurant-1',
    product_listing_id: 'product-1',
    requested_quantity: 20,
    unit_price: 2.80,
    status: 'SUBMITTED',
  };

  // Sample input submitted when requesting a product.
  const createDto: CreatePurchaseRequestDto = {
    productListingId: 'product-1',
    requestedQuantity: 20,
  };

  beforeEach(async () => {
    // Reset mock implementations and call history
    // to ensure that each test runs independently.
    vi.resetAllMocks();

    // Initialize the controller with mocked purchase request
    // and authentication service dependencies.
    const module: TestingModule =
      await Test.createTestingModule({
        controllers: [PurchaseRequestsController],
        providers: [
          {
            provide: PurchaseRequestsService,
            useValue: purchaseRequestsService,
          },
          {
            provide: AuthService,
            useValue: authService,
          },
        ],
      }).compile();

    controller = module.get<PurchaseRequestsController>(
      PurchaseRequestsController,
    );
  });

  // Verify that the controller is initialized successfully.
  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  // Test purchase request submission by a restaurant.
  describe('create', () => {
    it('should allow a restaurant to create a purchase request', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      purchaseRequestsService.create.mockResolvedValue(
        purchaseRequest,
      );

      const result = await controller.create(
        authenticatedRequest,
        createDto,
      );

      // Verify that the access token is extracted from the cookie.
      expect(authService.getCurrentUser).toHaveBeenCalledWith(
        'test-token',
      );

      // The restaurant identity must come from the authenticated
      // user rather than from the submitted request body.
      expect(
        purchaseRequestsService.create,
      ).toHaveBeenCalledWith(
        restaurant.id,
        createDto,
      );

      expect(result).toEqual(purchaseRequest);
    });
  });

  // Test retrieval of a restaurant's purchase request history.
  describe('findMine', () => {
    it('should allow a restaurant to retrieve its purchase requests', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      purchaseRequestsService.findMine.mockResolvedValue([
        purchaseRequest,
      ]);

      const result = await controller.findMine(
        authenticatedRequest,
      );

      // Forward the authenticated restaurant identity
      // so the service can retrieve its own purchase requests.
      expect(
        purchaseRequestsService.findMine,
      ).toHaveBeenCalledWith(
        restaurant.id,
      );

      expect(result).toEqual([purchaseRequest]);
    });
  });

  // Test retrieval of incoming purchase requests by a producer.
  describe('findReceived', () => {
    it('should allow a producer to retrieve incoming purchase requests', async () => {
      authService.getCurrentUser.mockResolvedValue(producer);

      purchaseRequestsService.findReceived.mockResolvedValue([
        purchaseRequest,
      ]);

      const result = await controller.findReceived(
        authenticatedRequest,
      );

      // Forward the producer identity so the service can
      // retrieve requests associated with their product listings.
      expect(
        purchaseRequestsService.findReceived,
      ).toHaveBeenCalledWith(
        producer.id,
      );

      expect(result).toEqual([purchaseRequest]);
    });
  });

  // Test purchase request cancellation by a restaurant.
  describe('cancel', () => {
    it('should allow a restaurant to cancel a purchase request', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      // Simulate the cancelled request returned by the service.
      const cancelledRequest = {
        ...purchaseRequest,
        status: 'CANCELLED',
      };

      purchaseRequestsService.cancel.mockResolvedValue(
        cancelledRequest,
      );

      const result = await controller.cancel(
        authenticatedRequest,
        'request-1',
      );

      // Forward the restaurant identity and purchase request ID.
      // Ownership and cancellation rules are enforced by the service.
      expect(
        purchaseRequestsService.cancel,
      ).toHaveBeenCalledWith(
        restaurant.id,
        'request-1',
      );

      expect(result).toEqual(cancelledRequest);
    });
  });

  // Test purchase request acceptance by a producer.
  describe('accept', () => {
    it('should allow a producer to accept a purchase request', async () => {
      authService.getCurrentUser.mockResolvedValue(producer);

      const acceptedRequest = {
        ...purchaseRequest,
        status: 'ACCEPTED',
      };

      purchaseRequestsService.accept.mockResolvedValue(
        acceptedRequest,
      );

      const result = await controller.accept(
        authenticatedRequest,
        'request-1',
      );

      // The controller delegates acceptance and inventory
      // deduction to the purchase request service.
      expect(
        purchaseRequestsService.accept,
      ).toHaveBeenCalledWith(
        producer.id,
        'request-1',
      );

      expect(result).toEqual(acceptedRequest);
    });
  });

  // Test purchase request rejection by a producer.
  describe('reject', () => {
    it('should allow a producer to reject a purchase request', async () => {
      authService.getCurrentUser.mockResolvedValue(producer);

      const rejectedRequest = {
        ...purchaseRequest,
        status: 'REJECTED',
      };

      purchaseRequestsService.reject.mockResolvedValue(
        rejectedRequest,
      );

      const result = await controller.reject(
        authenticatedRequest,
        'request-1',
      );

      expect(
        purchaseRequestsService.reject,
      ).toHaveBeenCalledWith(
        producer.id,
        'request-1',
      );

      expect(result).toEqual(rejectedRequest);
    });
  });

  // Test order completion by a restaurant.
  describe('complete', () => {
    it('should allow a restaurant to complete a purchase request', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      const completedRequest = {
        ...purchaseRequest,
        status: 'COMPLETED',
      };

      purchaseRequestsService.complete.mockResolvedValue(
        completedRequest,
      );

      const result = await controller.complete(
        authenticatedRequest,
        'request-1',
      );

      // The service is responsible for verifying that the order
      // is arranged and its fulfilment has been confirmed.
      expect(
        purchaseRequestsService.complete,
      ).toHaveBeenCalledWith(
        restaurant.id,
        'request-1',
      );

      expect(result).toEqual(completedRequest);
    });
  });

  // Define controller operations and their required roles
  // for reusable authentication and authorization tests.
  const endpoints = [
    {
      name: 'create',
      role: 'RESTAURANT',
      invoke: (request: Request) =>
        controller.create(request, createDto),
      mock: purchaseRequestsService.create,
    },
    {
      name: 'findMine',
      role: 'RESTAURANT',
      invoke: (request: Request) =>
        controller.findMine(request),
      mock: purchaseRequestsService.findMine,
    },
    {
      name: 'findReceived',
      role: 'PRODUCER',
      invoke: (request: Request) =>
        controller.findReceived(request),
      mock: purchaseRequestsService.findReceived,
    },
    {
      name: 'cancel',
      role: 'RESTAURANT',
      invoke: (request: Request) =>
        controller.cancel(request, 'request-1'),
      mock: purchaseRequestsService.cancel,
    },
    {
      name: 'accept',
      role: 'PRODUCER',
      invoke: (request: Request) =>
        controller.accept(request, 'request-1'),
      mock: purchaseRequestsService.accept,
    },
    {
      name: 'reject',
      role: 'PRODUCER',
      invoke: (request: Request) =>
        controller.reject(request, 'request-1'),
      mock: purchaseRequestsService.reject,
    },
    {
      name: 'complete',
      role: 'RESTAURANT',
      invoke: (request: Request) =>
        controller.complete(request, 'request-1'),
      mock: purchaseRequestsService.complete,
    },
  ];

  // Test authentication requirements across all controller operations.
  describe('authentication', () => {
    // Parameterized tests execute the same authentication
    // check separately for each endpoint.
    it.each(endpoints)(
      'should reject unauthenticated access to $name',
      async ({ invoke, mock }) => {
        await expect(
          invoke(guestRequest),
        ).rejects.toThrow(UnauthorizedException);

        // Requests without an access token must be rejected
        // before calling authentication or business logic.
        expect(
          authService.getCurrentUser,
        ).not.toHaveBeenCalled();

        expect(mock).not.toHaveBeenCalled();
      },
    );

    it.each(endpoints)(
      'should reject an invalid access token for $name',
      async ({ invoke, mock }) => {
        // Simulate authentication failure caused by
        // an invalid or expired access token.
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

  // Test role-based access control for purchase request operations.
  describe('role restrictions', () => {
    // Administrators cannot participate in purchase request
    // operations intended for restaurants and producers.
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

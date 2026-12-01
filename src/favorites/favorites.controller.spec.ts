
import { Test, TestingModule } from '@nestjs/testing';
import {
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import { FavoritesController } from './favorites.controller.js';
import { FavoritesService } from './favorites.service.js';
import { AuthService } from '../auth/auth.service.js';

describe('FavoritesController', () => {
  let controller: FavoritesController;

  // Mock the favorites service to isolate controller behaviour
  // from database operations and product availability checks.
  const favoritesService = {
    findAll: vi.fn(),
    add: vi.fn(),
    remove: vi.fn(),
  };

  // Mock authentication without verifying real JWTs.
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

  const productId = 'product-1';

  // Simulate an authenticated request containing an access token.
  const authenticatedRequest = {
    cookies: {
      rekolta_access_token: 'test-token',
    },
} as unknown as Request;


  // Simulate a guest request without an authentication token.
  const guestRequest = {
    cookies: {},
  } as Request;

  // Sample product listing saved by a restaurant.
  const product = {
    id: productId,
    name: 'Fresh Tomatoes',
    price: '2.80',
    unit: 'kg',
    quality: 'HIGH',
    available_quantity: 100,
  };

  beforeEach(async () => {
    // Reset mock implementations and call history
    // to ensure independent test execution.
    vi.resetAllMocks();

    // Initialize the controller with mocked dependencies.
    const module: TestingModule =
      await Test.createTestingModule({
        controllers: [FavoritesController],
        providers: [
          {
            provide: FavoritesService,
            useValue: favoritesService,
          },
          {
            provide: AuthService,
            useValue: authService,
          },
        ],
      }).compile();

    controller = module.get<FavoritesController>(
      FavoritesController,
    );
  });

  // Verify that the controller is initialized successfully.
  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  // Test successful retrieval of restaurant favorites.
  describe('findAll', () => {
    it('should return favorites for an authenticated restaurant', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      favoritesService.findAll.mockResolvedValue([product]);

      const result = await controller.findAll(
        authenticatedRequest,
      );

      // Verify that authentication uses the access token
      // extracted from the request cookie.
      expect(
        authService.getCurrentUser,
      ).toHaveBeenCalledWith('test-token');

      // Retrieve favorites using the authenticated user identity.
      expect(
        favoritesService.findAll,
      ).toHaveBeenCalledWith(restaurant.id);

      expect(result).toEqual([product]);
    });
  });

  // Test adding a product to restaurant favorites.
  describe('add', () => {
    it('should allow an authenticated restaurant to add a favorite', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      const addResult = {
        message: 'Product added to favorites.',
        isFavorite: true,
      };

      favoritesService.add.mockResolvedValue(addResult);

      const result = await controller.add(
        authenticatedRequest,
        productId,
      );

      // Forward the authenticated restaurant identity
      // and selected product identifier to the service.
      expect(
        favoritesService.add,
      ).toHaveBeenCalledWith(
        restaurant.id,
        productId,
      );

      expect(result).toEqual(addResult);
    });
  });

  // Test removing a product from restaurant favorites.
  describe('remove', () => {
    it('should allow an authenticated restaurant to remove a favorite', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      const removeResult = {
        message: 'Product removed from favorites.',
        isFavorite: false,
      };

      favoritesService.remove.mockResolvedValue(removeResult);

      const result = await controller.remove(
        authenticatedRequest,
        productId,
      );

      // Removal must use the authenticated restaurant identity.
      expect(
        favoritesService.remove,
      ).toHaveBeenCalledWith(
        restaurant.id,
        productId,
      );

      expect(result).toEqual(removeResult);
    });
  });

  // Define controller operations for reusable authentication
  // and role-based access control tests.
  const endpoints = [
    {
      name: 'findAll',
      invoke: (request: Request) =>
        controller.findAll(request),
      mock: favoritesService.findAll,
    },
    {
      name: 'add',
      invoke: (request: Request) =>
        controller.add(request, productId),
      mock: favoritesService.add,
    },
    {
      name: 'remove',
      invoke: (request: Request) =>
        controller.remove(request, productId),
      mock: favoritesService.remove,
    },
  ];

  // Test authentication requirements for all favorites endpoints.
  describe('authentication', () => {
    it.each(endpoints)(
      'should reject unauthenticated requests to $name',
      async ({ invoke, mock }) => {
        await expect(
          invoke(guestRequest),
        ).rejects.toThrow(UnauthorizedException);

        // Guest requests must be rejected before authentication
        // or favorites service operations are performed.
        expect(
          authService.getCurrentUser,
        ).not.toHaveBeenCalled();

        expect(mock).not.toHaveBeenCalled();
      },
    );

    it.each(endpoints)(
      'should reject invalid or expired tokens for $name',
      async ({ invoke, mock }) => {
        // Simulate authentication failure during token verification.
        authService.getCurrentUser.mockRejectedValue(
          new UnauthorizedException(
            'Invalid or expired authentication token.',
          ),
        );

        await expect(
          invoke(authenticatedRequest),
        ).rejects.toThrow(UnauthorizedException);

        expect(
          authService.getCurrentUser,
        ).toHaveBeenCalledWith('test-token');

        // Failed authentication must prevent favorites operations.
        expect(mock).not.toHaveBeenCalled();
      },
    );
  });

  // Test role-based access restrictions.
  describe('role restrictions', () => {
    it.each(endpoints)(
      'should prevent producer accounts from accessing $name',
      async ({ invoke, mock }) => {
        authService.getCurrentUser.mockResolvedValue(producer);

        await expect(
          invoke(authenticatedRequest),
        ).rejects.toThrow(ForbiddenException);

        // Producer accounts cannot manage restaurant favorites.
        expect(mock).not.toHaveBeenCalled();
      },
    );

    it.each(endpoints)(
      'should prevent administrator accounts from accessing $name',
      async ({ invoke, mock }) => {
        authService.getCurrentUser.mockResolvedValue(admin);

        await expect(
          invoke(authenticatedRequest),
        ).rejects.toThrow(ForbiddenException);

        // Administrator accounts cannot manage restaurant favorites.
        expect(mock).not.toHaveBeenCalled();
      },
    );
  });
});


import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import { RecommendationsController } from './recommendations.controller.js';
import { RecommendationsService } from './recommendations.service.js';
import { AuthService } from '../auth/auth.service.js';
import type { GetRecommendationsDto } from './dto/get-recommendations.dto.js';

describe('RecommendationsController', () => {
  let controller: RecommendationsController;

  // Mock the recommendation service to isolate controller
  // behaviour from database queries and ranking calculations.
  const recommendationsService = {
    getRecommendations: vi.fn(),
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

  // Sample recommendation search criteria submitted by a restaurant.
  const queryDto: GetRecommendationsDto = {
    categoryId: 'category-1',
    productName: 'Fresh Tomatoes',
    unit: 'kg',
    quantity: 50,
  };

  // Sample ranked product returned by the recommendation service.
  const recommendedProduct = {
    id: 'product-1',
    name: 'Fresh Tomatoes',
    price: '2.80',
    unit: 'kg',
    quality: 'PREMIUM',
    available_quantity: 100,
    distance: 25,
    priceScore: 1,
    qualityScore: 1,
    distanceScore: 1,
    recommendationScore: 1,
    rank: 1,
  };

  beforeEach(async () => {
    // Reset mock implementations and call history
    // to ensure independent test execution.
    vi.resetAllMocks();

    // Initialize the controller with mocked recommendation
    // and authentication service dependencies.
    const module: TestingModule =
      await Test.createTestingModule({
        controllers: [RecommendationsController],
        providers: [
          {
            provide: RecommendationsService,
            useValue: recommendationsService,
          },
          {
            provide: AuthService,
            useValue: authService,
          },
        ],
      }).compile();

    controller = module.get<RecommendationsController>(
      RecommendationsController,
    );
  });

  // Verify that the controller is initialized successfully.
  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  // Test successful recommendation requests.
  describe('getRecommendations', () => {
    it('should return recommendations for an authenticated restaurant', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      recommendationsService.getRecommendations.mockResolvedValue([
        recommendedProduct,
      ]);

      const result = await controller.getRecommendations(
        authenticatedRequest,
        queryDto,
      );

      // Verify that the access token is extracted
      // from the authentication cookie.
      expect(
        authService.getCurrentUser,
      ).toHaveBeenCalledWith('test-token');

      // Forward the authenticated restaurant identity
      // and all search criteria to the recommendation service.
      expect(
        recommendationsService.getRecommendations,
      ).toHaveBeenCalledWith(
        restaurant.id,
        'category-1',
        'Fresh Tomatoes',
        'kg',
        50,
      );

      // Return the ranked products without modifying their scores.
      expect(result).toEqual([recommendedProduct]);
    });

    it('should return an empty array when no matching products exist', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      recommendationsService.getRecommendations.mockResolvedValue(
        [],
      );

      const result = await controller.getRecommendations(
        authenticatedRequest,
        queryDto,
      );

      // An empty recommendation result is valid
      // and must not be treated as an error.
      expect(result).toEqual([]);
    });
  });

  // Test authentication requirements for recommendation requests.
  describe('authentication', () => {
    // Test different forms of missing or invalid authentication cookies.
    const invalidRequests = [
      {
        name: 'missing cookies',
        request: {} as Request,
      },
      {
        name: 'missing access token',
        request: {
          cookies: {},
        } as Request,
      },
      {
        name: 'empty access token',
        request: {
          cookies: {
            rekolta_access_token: '',
          },
       } as unknown as Request,
      },
      {
        name: 'non-string access token',
        request: {
          cookies: {
            rekolta_access_token: 123,
          },
       } as unknown as Request,
      },
    ];

    it.each(invalidRequests)(
      'should reject a request with $name',
      async ({ request }) => {
        await expect(
          controller.getRecommendations(
            request,
            queryDto,
          ),
        ).rejects.toThrow(UnauthorizedException);

        // Requests without a valid token value must be rejected
        // before authentication or recommendation processing.
        expect(
          authService.getCurrentUser,
        ).not.toHaveBeenCalled();

        expect(
          recommendationsService.getRecommendations,
        ).not.toHaveBeenCalled();
      },
    );

    it('should reject an invalid or expired access token', async () => {
      // Simulate authentication failure during token verification.
      authService.getCurrentUser.mockRejectedValue(
        new UnauthorizedException('Invalid access token.'),
      );

      await expect(
        controller.getRecommendations(
          authenticatedRequest,
          queryDto,
        ),
      ).rejects.toThrow(UnauthorizedException);

      expect(
        authService.getCurrentUser,
      ).toHaveBeenCalledWith('test-token');

      // Failed authentication must prevent recommendation processing.
      expect(
        recommendationsService.getRecommendations,
      ).not.toHaveBeenCalled();
    });
  });

  // Test role-based access control for the recommendation feature.
  describe('role restrictions', () => {
    // Only restaurant accounts are permitted to request recommendations.
    it.each([producer, admin])(
      'should prevent $role accounts from requesting recommendations',
      async (user) => {
        authService.getCurrentUser.mockResolvedValue(user);

        await expect(
          controller.getRecommendations(
            authenticatedRequest,
            queryDto,
          ),
        ).rejects.toThrow(ForbiddenException);

        // Unauthorized roles must not reach the recommendation service.
        expect(
          recommendationsService.getRecommendations,
        ).not.toHaveBeenCalled();
      },
    );
  });

  // Test propagation of errors originating from the recommendation service.
  describe('service errors', () => {
    it('should propagate an error when the restaurant location is unavailable', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      // Simulate a restaurant profile without geographical coordinates.
      recommendationsService.getRecommendations.mockRejectedValue(
        new BadRequestException(
          'Restaurant location is not available.',
        ),
      );

      await expect(
        controller.getRecommendations(
          authenticatedRequest,
          queryDto,
        ),
      ).rejects.toThrow(
        'Restaurant location is not available.',
      );

      // Verify that the request reached the service
      // before the location validation error occurred.
      expect(
        recommendationsService.getRecommendations,
      ).toHaveBeenCalledWith(
        restaurant.id,
        'category-1',
        'Fresh Tomatoes',
        'kg',
        50,
      );
    });
  });
});

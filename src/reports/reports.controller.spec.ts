
import { Test, TestingModule } from '@nestjs/testing';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';
import { AuthService } from '../auth/auth.service.js';
import type { CreateReportDto } from './dto/create-report.dto.js';

describe('ReportsController', () => {
  let controller: ReportsController;

  // Mock the reporting service to isolate controller behaviour
  // from database operations and report validation.
  const reportsService = {
    create: vi.fn(),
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

  // Simulate a request containing an authentication cookie.
  const authenticatedRequest = {
    cookies: {
      rekolta_access_token: 'test-token',
    },
} as unknown as Request

  // Sample report submission data.
  const reportDto: CreateReportDto = {
    productId: 'product-1',
    reason: 'The product description is misleading.',
  };

  // Sample successful report submission response.
  const reportResult = {
    message: 'Report submitted successfully.',
    report: {
      id: 'report-1',
      status: 'PENDING',
      created_at: new Date('2026-11-29T09:00:00.000Z'),
    },
  };

  beforeEach(async () => {
    // Reset mock implementations and call history
    // to ensure independent test execution.
    vi.resetAllMocks();

    // Initialize the controller with mocked dependencies.
    const module: TestingModule =
      await Test.createTestingModule({
        controllers: [ReportsController],
        providers: [
          {
            provide: ReportsService,
            useValue: reportsService,
          },
          {
            provide: AuthService,
            useValue: authService,
          },
        ],
      }).compile();

    controller = module.get<ReportsController>(
      ReportsController,
    );
  });

  // Verify that the controller is initialized successfully.
  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  // Test successful report submission.
  describe('create', () => {
    it('should allow an authenticated restaurant to submit a report', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      reportsService.create.mockResolvedValue(reportResult);

      const result = await controller.create(
        authenticatedRequest,
        reportDto,
      );

      // Verify that authentication uses the access token
      // extracted from the request cookie.
      expect(
        authService.getCurrentUser,
      ).toHaveBeenCalledWith('test-token');

      // Associate the report with the authenticated restaurant
      // rather than a user identifier supplied by the client.
      expect(
        reportsService.create,
      ).toHaveBeenCalledWith(
        restaurant.id,
        reportDto,
      );

      expect(result).toEqual(reportResult);
    });
  });

  // Test authentication requirements for report submission.
  describe('authentication', () => {
    // Test different forms of missing or malformed cookies.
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
          controller.create(request, reportDto),
        ).rejects.toThrow(UnauthorizedException);

        // Requests without a valid token value must be rejected
        // before authentication or report processing.
        expect(
          authService.getCurrentUser,
        ).not.toHaveBeenCalled();

        expect(
          reportsService.create,
        ).not.toHaveBeenCalled();
      },
    );

    it('should reject an invalid or expired access token', async () => {
      // Simulate authentication failure during token verification.
      authService.getCurrentUser.mockRejectedValue(
        new UnauthorizedException(
          'Invalid or expired authentication token.',
        ),
      );

      await expect(
        controller.create(
          authenticatedRequest,
          reportDto,
        ),
      ).rejects.toThrow(UnauthorizedException);

      expect(
        authService.getCurrentUser,
      ).toHaveBeenCalledWith('test-token');

      // Failed authentication must prevent report submission.
      expect(
        reportsService.create,
      ).not.toHaveBeenCalled();
    });
  });

  // Test role-based access restrictions.
  describe('role restrictions', () => {
    // Only restaurant accounts are permitted to report listings.
    it.each([producer, admin])(
      'should prevent $role accounts from submitting reports',
      async (user) => {
        authService.getCurrentUser.mockResolvedValue(user);

        await expect(
          controller.create(
            authenticatedRequest,
            reportDto,
          ),
        ).rejects.toThrow(ForbiddenException);

        // Unauthorized roles must not reach the reporting service.
        expect(
          reportsService.create,
        ).not.toHaveBeenCalled();
      },
    );
  });

  // Test propagation of errors originating from the reporting service.
  describe('service errors', () => {
    beforeEach(() => {
      authService.getCurrentUser.mockResolvedValue(restaurant);
    });

    it('should propagate a duplicate pending report error', async () => {
      reportsService.create.mockRejectedValue(
        new ConflictException(
          'You already have an open report for this listing.',
        ),
      );

      await expect(
        controller.create(
          authenticatedRequest,
          reportDto,
        ),
      ).rejects.toThrow(ConflictException);

      // Verify that the authenticated request reached the service
      // before the duplicate report was detected.
      expect(
        reportsService.create,
      ).toHaveBeenCalledWith(
        restaurant.id,
        reportDto,
      );
    });

    it('should propagate an error when the product listing is not found', async () => {
      reportsService.create.mockRejectedValue(
        new NotFoundException(
          'Product listing not found.',
        ),
      );

      await expect(
        controller.create(
          authenticatedRequest,
          reportDto,
        ),
      ).rejects.toThrow(NotFoundException);

      expect(
        reportsService.create,
      ).toHaveBeenCalledWith(
        restaurant.id,
        reportDto,
      );
    });
  });
});


import { Test, TestingModule } from '@nestjs/testing';
import {
  ForbiddenException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportsService } from './reports.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateReportDto } from './dto/create-report.dto.js';

describe('ReportsService', () => {
  let service: ReportsService;

  // Mock database operations used by the reporting feature.
  const prisma = {
    restaurant_profiles: {
      findUnique: vi.fn(),
    },
    product_listings: {
      findFirst: vi.fn(),
    },
    reports: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
  };

  const userId = 'restaurant-user-1';
  const restaurantId = 'restaurant-1';
  const productId = 'product-1';

  // Sample restaurant profile.
  const restaurant = {
    id: restaurantId,
  };

  // Sample product listing eligible for reporting.
  const product = {
    id: productId,
  };

  // Sample report submission.
  const reportDto: CreateReportDto = {
    productId,
    reason: 'The product description is misleading.',
  };

  // Sample newly created report.
  const report = {
    id: 'report-1',
    status: 'PENDING',
    created_at: new Date('2026-11-29T09:00:00.000Z'),
  };

  beforeEach(async () => {
    // Reset mock implementations and call history
    // to ensure independent test execution.
    vi.resetAllMocks();

    // Provide valid restaurant and product records by default.
    prisma.restaurant_profiles.findUnique.mockResolvedValue(
      restaurant,
    );

    prisma.product_listings.findFirst.mockResolvedValue(
      product,
    );

    // Assume no existing pending report by default.
    prisma.reports.findFirst.mockResolvedValue(null);

    prisma.reports.create.mockResolvedValue(report);

    // Initialize the service with the mocked Prisma dependency.
    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          ReportsService,
          {
            provide: PrismaService,
            useValue: prisma,
          },
        ],
      }).compile();

    service = module.get<ReportsService>(ReportsService);
  });

  // Verify that the service is initialized successfully.
  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // Test report submission and business rule validation.
  describe('create', () => {
    it('should create a pending report for a valid restaurant and listing', async () => {
      const result = await service.create(userId, reportDto);

      // Resolve the restaurant profile using the authenticated user.
      expect(
        prisma.restaurant_profiles.findUnique,
      ).toHaveBeenCalledWith({
        where: {
          user_id: userId,
        },
        select: {
          id: true,
        },
      });

      // Associate the report with the authenticated restaurant
      // and the selected product listing.
      expect(prisma.reports.create).toHaveBeenCalledWith({
        data: {
          restaurant_id: restaurantId,
          product_listing_id: productId,
          reason: reportDto.reason,
          status: 'PENDING',
        },
        select: {
          id: true,
          status: true,
          created_at: true,
        },
      });

      // Newly submitted reports must await administrator review.
      expect(result).toEqual({
        message: 'Report submitted successfully.',
        report,
      });
    });

    it('should trim surrounding whitespace from the report reason', async () => {
      await service.create(userId, {
        ...reportDto,
        reason: '  The product description is misleading.  ',
      });

      // Store the normalized report reason.
      expect(prisma.reports.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            reason: 'The product description is misleading.',
          }),
        }),
      );
    });

    it('should reject a user without a restaurant profile', async () => {
      prisma.restaurant_profiles.findUnique.mockResolvedValue(
        null,
      );

      await expect(
        service.create(userId, reportDto),
      ).rejects.toThrow(ForbiddenException);

      // Users without a restaurant profile must not
      // proceed with report submission.
      expect(
        prisma.product_listings.findFirst,
      ).not.toHaveBeenCalled();

      expect(
        prisma.reports.findFirst,
      ).not.toHaveBeenCalled();

      expect(
        prisma.reports.create,
      ).not.toHaveBeenCalled();
    });

    it('should check that the reported listing is active and visible', async () => {
      await service.create(userId, reportDto);

      // Hidden and inactive listings are not eligible
      // for new report submissions.
      expect(
        prisma.product_listings.findFirst,
      ).toHaveBeenCalledWith({
        where: {
          id: productId,
          is_active: true,
          is_hidden: false,
        },
        select: {
          id: true,
        },
      });
    });

    it('should reject an unavailable or nonexistent product listing', async () => {
      // Simulate a listing that does not satisfy
      // the visibility and activity requirements.
      prisma.product_listings.findFirst.mockResolvedValue(
        null,
      );

      await expect(
        service.create(userId, reportDto),
      ).rejects.toThrow(NotFoundException);

      // Invalid listings must not proceed to report creation.
      expect(
        prisma.reports.findFirst,
      ).not.toHaveBeenCalled();

      expect(
        prisma.reports.create,
      ).not.toHaveBeenCalled();
    });

    it('should check for pending reports belonging to the same restaurant and listing', async () => {
      await service.create(userId, reportDto);

      // Only pending reports from the same restaurant
      // for the same listing prevent a new submission.
      expect(
        prisma.reports.findFirst,
      ).toHaveBeenCalledWith({
        where: {
          restaurant_id: restaurantId,
          product_listing_id: productId,
          status: 'PENDING',
        },
      });

      // Duplicate report validation must occur before creation.
      expect(
        prisma.reports.findFirst.mock.invocationCallOrder[0],
      ).toBeLessThan(
        prisma.reports.create.mock.invocationCallOrder[0],
      );
    });

    it('should prevent duplicate pending reports for the same listing', async () => {
      prisma.reports.findFirst.mockResolvedValue({
        id: 'existing-report-1',
        restaurant_id: restaurantId,
        product_listing_id: productId,
        status: 'PENDING',
      });

      await expect(
        service.create(userId, reportDto),
      ).rejects.toThrow(ConflictException);

      // A restaurant cannot submit another report while
      // its existing report for the listing remains pending.
      expect(
        prisma.reports.create,
      ).not.toHaveBeenCalled();
    });

    it('should propagate unexpected database errors during report creation', async () => {
      const databaseError = new Error(
        'Database connection failed.',
      );

      prisma.reports.create.mockRejectedValue(databaseError);

      // Database failures must not produce a successful
      // report submission response.
      await expect(
        service.create(userId, reportDto),
      ).rejects.toBe(databaseError);
    });
  });
});

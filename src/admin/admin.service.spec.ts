
import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminService } from './admin.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('AdminService', () => {
  let service: AdminService;

  // Mock database operations used by administrative features.
  const prisma = {
    users: {
      count: vi.fn(),
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
    product_listings: {
      count: vi.fn(),
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
    reports: {
      count: vi.fn(),
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
    categories: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  };

  const userId = 'producer-user-1';
  const productId = 'product-1';
  const reportId = 'report-1';
  const adminId = 'admin-user-1';
  const categoryId = 'category-1';

  // Sample manageable user account.
  const user = {
    id: userId,
    email: 'producer@example.com',
    full_name: 'Sample Producer',
    role: 'PRODUCER',
    is_blocked: false,
    created_at: new Date('2026-11-01'),
    producer_profiles: {
      business_name: 'Green Harvest Farm',
      city: 'Sandanski',
    },
    restaurant_profiles: null,
  };

  // Sample product listing available for moderation.
  const product = {
    id: productId,
    name: 'Fresh Tomatoes',
    price: '2.80',
    unit: 'kg',
    available_quantity: 100,
    is_active: true,
    is_hidden: false,
    created_at: new Date('2026-11-01'),
    categories: {
      id: categoryId,
      name: 'Vegetables',
    },
    producer_profiles: {
      business_name: 'Green Harvest Farm',
      city: 'Sandanski',
    },
    _count: {
      reports: 1,
    },
  };

  // Sample pending report containing moderation information.
  const report = {
    id: reportId,
    reason: 'The product description is misleading.',
    status: 'PENDING',
    admin_notes: null,
    created_at: new Date('2026-11-20'),
    updated_at: new Date('2026-11-20'),
    product_listings: {
      id: productId,
      name: 'Fresh Tomatoes',
      description: 'Locally grown tomatoes.',
      is_hidden: false,
      is_active: true,
      product_images: [],
      producer_profiles: {
        user_id: userId,
        business_name: 'Green Harvest Farm',
        city: 'Sandanski',
      },
    },
    restaurant_profiles: {
      restaurant_name: 'Olive Restaurant',
    },
    users: null,
  };

  // Sample product category.
  const category = {
    id: categoryId,
    name: 'Vegetables',
    description: 'Fresh seasonal vegetables.',
  };

  beforeEach(async () => {
    // Reset mock implementations and call history between tests.
    vi.resetAllMocks();

    // Provide sample dashboard statistics.
    prisma.users.count
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(4);

    prisma.product_listings.count.mockResolvedValue(19);
    prisma.reports.count.mockResolvedValue(2);

    // Provide sample records for administrative retrieval.
    prisma.users.findMany.mockResolvedValue([user]);
    prisma.product_listings.findMany.mockResolvedValue([product]);
    prisma.reports.findMany.mockResolvedValue([report]);

    // Simulate successful moderation operations by default.
    prisma.users.updateMany.mockResolvedValue({ count: 1 });

    prisma.product_listings.updateMany.mockResolvedValue({
      count: 1,
    });

    prisma.reports.updateMany.mockResolvedValue({
      count: 1,
    });

    // Provide category records and successful category operations.
    prisma.categories.findMany.mockResolvedValue([
      {
        ...category,
        _count: {
          product_listings: 5,
        },
      },
    ]);

    prisma.categories.findUnique.mockResolvedValue({
      id: categoryId,
      _count: {
        product_listings: 0,
      },
    });

    prisma.categories.create.mockResolvedValue(category);
    prisma.categories.update.mockResolvedValue(category);
    prisma.categories.delete.mockResolvedValue(category);

    // Initialize the service with the mocked Prisma dependency.
    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          AdminService,
          {
            provide: PrismaService,
            useValue: prisma,
          },
        ],
      }).compile();

    service = module.get<AdminService>(AdminService);
  });

  // Verify that the service is initialized successfully.
  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // Test administrative dashboard statistics.
  describe('getStats', () => {
    it('should return the correct administrative statistics', async () => {
      const result = await service.getStats();

      // Count restaurant and producer accounts separately.
      expect(prisma.users.count).toHaveBeenNthCalledWith(
        1,
        {
          where: {
            role: 'RESTAURANT',
          },
        },
      );

      expect(prisma.users.count).toHaveBeenNthCalledWith(
        2,
        {
          where: {
            role: 'PRODUCER',
          },
        },
      );

      // Count all listings and only pending reports.
      expect(
        prisma.product_listings.count,
      ).toHaveBeenCalledWith();

      expect(prisma.reports.count).toHaveBeenCalledWith({
        where: {
          status: 'PENDING',
        },
      });

      expect(result).toEqual({
        restaurants: 3,
        producers: 4,
        productListings: 19,
        pendingReports: 2,
      });
    });
  });

  // Test retrieval of manageable user accounts.
  describe('getUsers', () => {
    it('should retrieve producer and restaurant accounts without sensitive password information', async () => {
      const result = await service.getUsers();

      // Administrator accounts must not appear in the
      // manageable user list.
      expect(prisma.users.findMany).toHaveBeenCalledWith({
        where: {
          role: {
            in: ['PRODUCER', 'RESTAURANT'],
          },
        },
        select: {
          id: true,
          email: true,
          full_name: true,
          role: true,
          is_blocked: true,
          created_at: true,
          producer_profiles: {
            select: {
              business_name: true,
              city: true,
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

      expect(result).toEqual([user]);
      expect(result[0]).not.toHaveProperty('password_hash');
    });

    it('should return an empty array when no manageable users exist', async () => {
      prisma.users.findMany.mockResolvedValue([]);

      const result = await service.getUsers();

      expect(result).toEqual([]);
    });
  });

  // Test blocking and unblocking user accounts.
  describe('updateUserBlock', () => {
    it('should block a manageable user account', async () => {
      const result = await service.updateUserBlock(
        userId,
        true,
      );

      // Restrict account moderation to producer
      // and restaurant accounts.
      expect(prisma.users.updateMany).toHaveBeenCalledWith({
        where: {
          id: userId,
          role: {
            in: ['PRODUCER', 'RESTAURANT'],
          },
        },
        data: {
          is_blocked: true,
          updated_at: expect.any(Date),
        },
      });

      expect(result).toEqual({
        message: 'User blocked successfully.',
        id: userId,
        isBlocked: true,
      });
    });

    it('should unblock a manageable user account', async () => {
      const result = await service.updateUserBlock(
        userId,
        false,
      );

      expect(prisma.users.updateMany).toHaveBeenCalledWith({
        where: {
          id: userId,
          role: {
            in: ['PRODUCER', 'RESTAURANT'],
          },
        },
        data: {
          is_blocked: false,
          updated_at: expect.any(Date),
        },
      });

      expect(result).toEqual({
        message: 'User unblocked successfully.',
        id: userId,
        isBlocked: false,
      });
    });

    it('should reject moderation of a nonexistent or non-manageable account', async () => {
      // Simulate an account that does not satisfy
      // the identifier and role restrictions.
      prisma.users.updateMany.mockResolvedValue({
        count: 0,
      });

      await expect(
        service.updateUserBlock(adminId, true),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // Test administrative retrieval of product listings.
  describe('getProducts', () => {
    it('should retrieve product listings with moderation information', async () => {
      const result = await service.getProducts();

      // Administrators must be able to inspect all listings,
      // including hidden and inactive products.
      expect(
        prisma.product_listings.findMany,
      ).toHaveBeenCalledWith({
        select: {
          id: true,
          name: true,
          price: true,
          unit: true,
          available_quantity: true,
          is_active: true,
          is_hidden: true,
          created_at: true,
          categories: {
            select: {
              id: true,
              name: true,
            },
          },
          producer_profiles: {
            select: {
              business_name: true,
              city: true,
            },
          },
          _count: {
            select: {
              reports: true,
            },
          },
        },
        orderBy: {
          created_at: 'desc',
        },
      });

      expect(result).toEqual([product]);
    });

    it('should return an empty array when no product listings exist', async () => {
      prisma.product_listings.findMany.mockResolvedValue([]);

      const result = await service.getProducts();

      expect(result).toEqual([]);
    });
  });

  // Test hiding and restoring product listings.
  describe('updateProductVisibility', () => {
    it('should hide a product listing', async () => {
      const result = await service.updateProductVisibility(
        productId,
        true,
      );

      // Hide the listing without deleting it or changing
      // its active status.
      expect(
        prisma.product_listings.updateMany,
      ).toHaveBeenCalledWith({
        where: {
          id: productId,
        },
        data: {
          is_hidden: true,
          updated_at: expect.any(Date),
        },
      });

      expect(result).toEqual({
        message: 'Product hidden successfully.',
        id: productId,
        isHidden: true,
      });
    });

    it('should restore the visibility of a hidden listing', async () => {
      const result = await service.updateProductVisibility(
        productId,
        false,
      );

      expect(
        prisma.product_listings.updateMany,
      ).toHaveBeenCalledWith({
        where: {
          id: productId,
        },
        data: {
          is_hidden: false,
          updated_at: expect.any(Date),
        },
      });

      expect(result).toEqual({
        message: 'Product restored successfully.',
        id: productId,
        isHidden: false,
      });
    });

    it('should reject visibility updates for nonexistent listings', async () => {
      prisma.product_listings.updateMany.mockResolvedValue({
        count: 0,
      });

      await expect(
        service.updateProductVisibility(productId, true),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // Test retrieval of reports and related moderation information.
  describe('getReports', () => {
    it('should retrieve reports with listing, producer and restaurant information', async () => {
      const result = await service.getReports();

      // Include the information required by administrators
      // to investigate and review submitted reports.
      expect(prisma.reports.findMany).toHaveBeenCalledWith({
        select: {
          id: true,
          reason: true,
          status: true,
          admin_notes: true,
          created_at: true,
          updated_at: true,
          product_listings: {
            select: {
              id: true,
              name: true,
              description: true,
              is_hidden: true,
              is_active: true,
              product_images: {
                select: {
                  id: true,
                  image_url: true,
                  is_cover: true,
                  sort_order: true,
                },
                orderBy: {
                  sort_order: 'asc',
                },
              },
              producer_profiles: {
                select: {
                  user_id: true,
                  business_name: true,
                  city: true,
                },
              },
            },
          },
          restaurant_profiles: {
            select: {
              restaurant_name: true,
            },
          },
          users: {
            select: {
              full_name: true,
            },
          },
        },
        orderBy: {
          created_at: 'desc',
        },
      });

      expect(result).toEqual([report]);
    });

    it('should return an empty array when no reports exist', async () => {
      prisma.reports.findMany.mockResolvedValue([]);

      const result = await service.getReports();

      expect(result).toEqual([]);
    });
  });

  // Test administrator review of submitted reports.
  describe('updateReport', () => {
    it('should resolve a report and record the reviewing administrator', async () => {
      const result = await service.updateReport(
        reportId,
        adminId,
        {
          status: 'RESOLVED',
          adminNotes: '  Listing investigated and moderated.  ',
        },
      );

      // Store the review status, administrator identity
      // and normalized review notes.
      expect(prisma.reports.updateMany).toHaveBeenCalledWith({
        where: {
          id: reportId,
        },
        data: {
          status: 'RESOLVED',
          reviewed_by: adminId,
          admin_notes: 'Listing investigated and moderated.',
          updated_at: expect.any(Date),
        },
      });

      expect(result).toEqual({
        message: 'Report updated successfully.',
        id: reportId,
        status: 'RESOLVED',
      });
    });

    it('should allow an administrator to dismiss a report', async () => {
      const result = await service.updateReport(
        reportId,
        adminId,
        {
          status: 'DISMISSED',
          adminNotes: 'No violation was identified.',
        },
      );

      expect(prisma.reports.updateMany).toHaveBeenCalledWith({
        where: {
          id: reportId,
        },
        data: {
          status: 'DISMISSED',
          reviewed_by: adminId,
          admin_notes: 'No violation was identified.',
          updated_at: expect.any(Date),
        },
      });

      expect(result).toEqual({
        message: 'Report updated successfully.',
        id: reportId,
        status: 'DISMISSED',
      });
    });

    it('should preserve existing administrator notes when notes are omitted', async () => {
      await service.updateReport(
        reportId,
        adminId,
        {
          status: 'RESOLVED',
        },
      );

      const updateCall =
        prisma.reports.updateMany.mock.calls[0][0];

      // Omitting notes must not overwrite existing notes.
      expect(updateCall.data).not.toHaveProperty(
        'admin_notes',
      );
    });

    it('should clear administrator notes when an empty value is provided', async () => {
      await service.updateReport(
        reportId,
        adminId,
        {
          status: 'DISMISSED',
          adminNotes: '   ',
        },
      );

      // Empty notes are stored as null.
      expect(prisma.reports.updateMany).toHaveBeenCalledWith({
        where: {
          id: reportId,
        },
        data: {
          status: 'DISMISSED',
          reviewed_by: adminId,
          admin_notes: null,
          updated_at: expect.any(Date),
        },
      });
    });

    it('should reject updates to nonexistent reports', async () => {
      prisma.reports.updateMany.mockResolvedValue({
        count: 0,
      });

      await expect(
        service.updateReport(reportId, adminId, {
          status: 'RESOLVED',
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // Test retrieval of product categories.
  describe('getCategories', () => {
    it('should retrieve categories alphabetically with their listing counts', async () => {
      const result = await service.getCategories();

      expect(prisma.categories.findMany).toHaveBeenCalledWith({
        select: {
          id: true,
          name: true,
          description: true,
          _count: {
            select: {
              product_listings: true,
            },
          },
        },
        orderBy: {
          name: 'asc',
        },
      });

      expect(result).toEqual([
        {
          ...category,
          _count: {
            product_listings: 5,
          },
        },
      ]);
    });
  });

  // Test creation of product categories.
  describe('createCategory', () => {
    it('should create a category with normalized name and description', async () => {
      const result = await service.createCategory({
        name: '  Vegetables  ',
        description: '  Fresh seasonal vegetables.  ',
      });

      expect(prisma.categories.create).toHaveBeenCalledWith({
        data: {
          name: 'Vegetables',
          description: 'Fresh seasonal vegetables.',
        },
      });

      expect(result).toEqual(category);
    });

    it('should store a missing description as null', async () => {
      await service.createCategory({
        name: 'Vegetables',
      });

      expect(prisma.categories.create).toHaveBeenCalledWith({
        data: {
          name: 'Vegetables',
          description: null,
        },
      });
    });

    it('should reject an empty category name', async () => {
      await expect(
        service.createCategory({
          name: '   ',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.categories.create,
      ).not.toHaveBeenCalled();
    });

    it('should reject a duplicate category name', async () => {
      // Simulate a database unique constraint violation.
      prisma.categories.create.mockRejectedValue({
        code: 'P2002',
      });

      await expect(
        service.createCategory({
          name: 'Vegetables',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should propagate unexpected category creation errors', async () => {
      const databaseError = new Error(
        'Database connection failed.',
      );

      prisma.categories.create.mockRejectedValue(
        databaseError,
      );

      await expect(
        service.createCategory({
          name: 'Vegetables',
        }),
      ).rejects.toBe(databaseError);
    });
  });

  // Test updates to existing product categories.
  describe('updateCategory', () => {
    it('should update the category name and description', async () => {
      const updatedCategory = {
        ...category,
        name: 'Seasonal Vegetables',
        description: 'Locally grown seasonal produce.',
      };

      prisma.categories.update.mockResolvedValue(
        updatedCategory,
      );

      const result = await service.updateCategory(
        categoryId,
        {
          name: '  Seasonal Vegetables  ',
          description: '  Locally grown seasonal produce.  ',
        },
      );

      expect(prisma.categories.update).toHaveBeenCalledWith({
        where: {
          id: categoryId,
        },
        data: {
          name: 'Seasonal Vegetables',
          description: 'Locally grown seasonal produce.',
        },
      });

      expect(result).toEqual(updatedCategory);
    });

    it('should update only the category name when the description is omitted', async () => {
      await service.updateCategory(categoryId, {
        name: 'Seasonal Vegetables',
      });

      // Unspecified fields must remain unchanged.
      expect(prisma.categories.update).toHaveBeenCalledWith({
        where: {
          id: categoryId,
        },
        data: {
          name: 'Seasonal Vegetables',
        },
      });
    });

    it('should allow clearing the category description', async () => {
      await service.updateCategory(categoryId, {
        description: '   ',
      });

      expect(prisma.categories.update).toHaveBeenCalledWith({
        where: {
          id: categoryId,
        },
        data: {
          description: null,
        },
      });
    });

    it('should reject an empty updated category name', async () => {
      await expect(
        service.updateCategory(categoryId, {
          name: '   ',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.categories.update,
      ).not.toHaveBeenCalled();
    });

    it('should reject an update without category changes', async () => {
      await expect(
        service.updateCategory(categoryId, {}),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.categories.update,
      ).not.toHaveBeenCalled();
    });

    it('should reject updates to nonexistent categories', async () => {
      // Simulate Prisma failing to find the category.
      prisma.categories.update.mockRejectedValue({
        code: 'P2025',
      });

      await expect(
        service.updateCategory(categoryId, {
          name: 'Seasonal Vegetables',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should reject updates that introduce duplicate category names', async () => {
      prisma.categories.update.mockRejectedValue({
        code: 'P2002',
      });

      await expect(
        service.updateCategory(categoryId, {
          name: 'Fruits',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should propagate unexpected category update errors', async () => {
      const databaseError = new Error(
        'Database connection failed.',
      );

      prisma.categories.update.mockRejectedValue(
        databaseError,
      );

      await expect(
        service.updateCategory(categoryId, {
          name: 'Seasonal Vegetables',
        }),
      ).rejects.toBe(databaseError);
    });
  });

  // Test category deletion and referential integrity restrictions.
  describe('deleteCategory', () => {
    it('should delete a category without associated product listings', async () => {
      const result = await service.deleteCategory(
        categoryId,
      );

      // Check the category and its associated listing count
      // before attempting deletion.
      expect(prisma.categories.findUnique).toHaveBeenCalledWith({
        where: {
          id: categoryId,
        },
        select: {
          id: true,
          _count: {
            select: {
              product_listings: true,
            },
          },
        },
      });

      expect(prisma.categories.delete).toHaveBeenCalledWith({
        where: {
          id: categoryId,
        },
      });

      expect(result).toEqual({
        message: 'Category deleted successfully.',
      });
    });

    it('should reject deletion of a nonexistent category', async () => {
      prisma.categories.findUnique.mockResolvedValue(null);

      await expect(
        service.deleteCategory(categoryId),
      ).rejects.toThrow(NotFoundException);

      expect(
        prisma.categories.delete,
      ).not.toHaveBeenCalled();
    });

    it('should prevent deletion of a category containing product listings', async () => {
      prisma.categories.findUnique.mockResolvedValue({
        id: categoryId,
        _count: {
          product_listings: 5,
        },
      });

      await expect(
        service.deleteCategory(categoryId),
      ).rejects.toThrow(ConflictException);

      // Categories referenced by listings must not be deleted.
      expect(
        prisma.categories.delete,
      ).not.toHaveBeenCalled();
    });

    it('should handle a foreign key constraint violation during deletion', async () => {
      // Simulate a listing being associated with the category
      // after the initial listing count check.
      prisma.categories.delete.mockRejectedValue({
        code: 'P2003',
      });

      await expect(
        service.deleteCategory(categoryId),
      ).rejects.toThrow(ConflictException);
    });

    it('should handle a category that no longer exists during deletion', async () => {
      // Simulate another operation deleting the category
      // after the initial existence check.
      prisma.categories.delete.mockRejectedValue({
        code: 'P2025',
      });

      await expect(
        service.deleteCategory(categoryId),
      ).rejects.toThrow(NotFoundException);
    });

    it('should propagate unexpected category deletion errors', async () => {
      const databaseError = new Error(
        'Database connection failed.',
      );

      prisma.categories.delete.mockRejectedValue(
        databaseError,
      );

      await expect(
        service.deleteCategory(categoryId),
      ).rejects.toBe(databaseError);
    });
  });
});

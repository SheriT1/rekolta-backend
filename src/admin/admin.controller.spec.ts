
import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';
import { AdminGuard } from './admin.guard.js';
import type { AdminRequest } from './admin.guard.js';

describe('AdminController', () => {
  let controller: AdminController;

  // Mock administrative service methods to isolate
  // controller behaviour from database operations.
  const adminService = {
    getStats: vi.fn(),
    getUsers: vi.fn(),
    updateUserBlock: vi.fn(),
    getProducts: vi.fn(),
    updateProductVisibility: vi.fn(),
    getReports: vi.fn(),
    updateReport: vi.fn(),
    getCategories: vi.fn(),
    createCategory: vi.fn(),
    updateCategory: vi.fn(),
    deleteCategory: vi.fn(),
  };

  // Mock the guard because authentication is handled
  // separately from controller business operations.
  const adminGuard = {
    canActivate: vi.fn(),
  };

  const adminId = 'admin-user-1';
  const userId = 'producer-user-1';
  const productId = 'product-1';
  const reportId = 'report-1';
  const categoryId = 'category-1';

  // Simulate a request authenticated by the administrator guard.
  const adminRequest = {
    adminUser: {
      id: adminId,
    },
  } as unknown as AdminRequest;

  // Sample manageable user account.
  const user = {
    id: userId,
    email: 'producer@example.com',
    full_name: 'Sample Producer',
    role: 'PRODUCER',
    is_blocked: false,
  };

  // Sample product listing available for moderation.
  const product = {
    id: productId,
    name: 'Fresh Tomatoes',
    price: '2.80',
    unit: 'kg',
    is_active: true,
    is_hidden: false,
  };

  // Sample pending report.
  const report = {
    id: reportId,
    reason: 'The product description is misleading.',
    status: 'PENDING',
    admin_notes: null,
  };

  // Sample product category.
  const category = {
    id: categoryId,
    name: 'Vegetables',
    description: 'Fresh seasonal vegetables.',
  };

  beforeEach(async () => {
    // Reset mock implementations and call history
    // to ensure independent test execution.
    vi.resetAllMocks();

    adminGuard.canActivate.mockReturnValue(true);

    // Initialize the controller with a mocked service
    // and replace the real authentication guard.
    const module: TestingModule =
      await Test.createTestingModule({
        controllers: [AdminController],
        providers: [
          {
            provide: AdminService,
            useValue: adminService,
          },
        ],
      })
        .overrideGuard(AdminGuard)
        .useValue(adminGuard)
        .compile();

    controller = module.get<AdminController>(
      AdminController,
    );
  });

  // Verify that the controller is initialized successfully.
  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  // Verify that the administrator guard is registered
  // at controller level to protect administrative endpoints.
  it('should register the administrator guard', () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      AdminController,
    );

    expect(guards).toContain(AdminGuard);
  });

  // Test retrieval of administrative dashboard statistics.
  describe('getStats', () => {
    it('should return administrative dashboard statistics', async () => {
      const stats = {
        restaurants: 3,
        producers: 4,
        productListings: 19,
        pendingReports: 2,
      };

      adminService.getStats.mockResolvedValue(stats);

      const result = await controller.getStats();

      expect(
        adminService.getStats,
      ).toHaveBeenCalledOnce();

      expect(result).toEqual(stats);
    });
  });

  // Test retrieval of manageable user accounts.
  describe('getUsers', () => {
    it('should return manageable user accounts', async () => {
      adminService.getUsers.mockResolvedValue([user]);

      const result = await controller.getUsers();

      expect(
        adminService.getUsers,
      ).toHaveBeenCalledOnce();

      expect(result).toEqual([user]);
    });
  });

  // Test blocking and unblocking user accounts.
  describe('updateUserBlock', () => {
    it('should forward a user blocking request', async () => {
      const blockResult = {
        message: 'User blocked successfully.',
        id: userId,
        isBlocked: true,
      };

      adminService.updateUserBlock.mockResolvedValue(
        blockResult,
      );

      const result = await controller.updateUserBlock(
        userId,
        {
          isBlocked: true,
        },
      );

      // Forward the selected user identifier and block state.
      expect(
        adminService.updateUserBlock,
      ).toHaveBeenCalledWith(userId, true);

      expect(result).toEqual(blockResult);
    });

    it('should forward a user unblocking request', async () => {
      const unblockResult = {
        message: 'User unblocked successfully.',
        id: userId,
        isBlocked: false,
      };

      adminService.updateUserBlock.mockResolvedValue(
        unblockResult,
      );

      const result = await controller.updateUserBlock(
        userId,
        {
          isBlocked: false,
        },
      );

      expect(
        adminService.updateUserBlock,
      ).toHaveBeenCalledWith(userId, false);

      expect(result).toEqual(unblockResult);
    });

    it('should propagate an error for a nonexistent or non-manageable account', async () => {
      adminService.updateUserBlock.mockRejectedValue(
        new NotFoundException(
          'Manageable user account not found.',
        ),
      );

      await expect(
        controller.updateUserBlock(userId, {
          isBlocked: true,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // Test retrieval of product listings for moderation.
  describe('getProducts', () => {
    it('should return product listings for administrative moderation', async () => {
      adminService.getProducts.mockResolvedValue([product]);

      const result = await controller.getProducts();

      expect(
        adminService.getProducts,
      ).toHaveBeenCalledOnce();

      expect(result).toEqual([product]);
    });
  });

  // Test hiding and restoring product listings.
  describe('updateProductVisibility', () => {
    it('should forward a request to hide a product listing', async () => {
      const hideResult = {
        message: 'Product hidden successfully.',
        id: productId,
        isHidden: true,
      };

      adminService.updateProductVisibility.mockResolvedValue(
        hideResult,
      );

      const result =
        await controller.updateProductVisibility(
          productId,
          {
            isHidden: true,
          },
        );

      // Forward the product identifier and visibility state.
      expect(
        adminService.updateProductVisibility,
      ).toHaveBeenCalledWith(productId, true);

      expect(result).toEqual(hideResult);
    });

    it('should forward a request to restore a product listing', async () => {
      const restoreResult = {
        message: 'Product restored successfully.',
        id: productId,
        isHidden: false,
      };

      adminService.updateProductVisibility.mockResolvedValue(
        restoreResult,
      );

      const result =
        await controller.updateProductVisibility(
          productId,
          {
            isHidden: false,
          },
        );

      expect(
        adminService.updateProductVisibility,
      ).toHaveBeenCalledWith(productId, false);

      expect(result).toEqual(restoreResult);
    });

    it('should propagate an error for a nonexistent product listing', async () => {
      adminService.updateProductVisibility.mockRejectedValue(
        new NotFoundException(
          'Product listing not found.',
        ),
      );

      await expect(
        controller.updateProductVisibility(productId, {
          isHidden: true,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // Test retrieval of submitted reports.
  describe('getReports', () => {
    it('should return reports for administrative review', async () => {
      adminService.getReports.mockResolvedValue([report]);

      const result = await controller.getReports();

      expect(
        adminService.getReports,
      ).toHaveBeenCalledOnce();

      expect(result).toEqual([report]);
    });
  });

  // Test report review and administrator identification.
  describe('updateReport', () => {
    it('should forward a report resolution with the authenticated administrator identity', async () => {
      const updateResult = {
        message: 'Report updated successfully.',
        id: reportId,
        status: 'RESOLVED',
      };

      adminService.updateReport.mockResolvedValue(
        updateResult,
      );

      const result = await controller.updateReport(
        adminRequest,
        reportId,
        {
          status: 'RESOLVED',
          adminNotes: 'Listing investigated and moderated.',
        },
      );

      // The reviewing administrator must be identified
      // through the authenticated request.
      expect(
        adminService.updateReport,
      ).toHaveBeenCalledWith(
        reportId,
        adminId,
        {
          status: 'RESOLVED',
          adminNotes: 'Listing investigated and moderated.',
        },
      );

      expect(result).toEqual(updateResult);
    });

    it('should forward a report dismissal request', async () => {
      const updateResult = {
        message: 'Report updated successfully.',
        id: reportId,
        status: 'DISMISSED',
      };

      adminService.updateReport.mockResolvedValue(
        updateResult,
      );

      const result = await controller.updateReport(
        adminRequest,
        reportId,
        {
          status: 'DISMISSED',
          adminNotes: 'No violation was identified.',
        },
      );

      expect(
        adminService.updateReport,
      ).toHaveBeenCalledWith(
        reportId,
        adminId,
        {
          status: 'DISMISSED',
          adminNotes: 'No violation was identified.',
        },
      );

      expect(result).toEqual(updateResult);
    });

    it('should propagate an error for a nonexistent report', async () => {
      adminService.updateReport.mockRejectedValue(
        new NotFoundException('Report not found.'),
      );

      await expect(
        controller.updateReport(
          adminRequest,
          reportId,
          {
            status: 'RESOLVED',
          },
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // Test retrieval of product categories.
  describe('getCategories', () => {
    it('should return the available product categories', async () => {
      adminService.getCategories.mockResolvedValue([
        category,
      ]);

      const result = await controller.getCategories();

      expect(
        adminService.getCategories,
      ).toHaveBeenCalledOnce();

      expect(result).toEqual([category]);
    });
  });

  // Test category creation requests.
  describe('createCategory', () => {
    it('should forward category creation data', async () => {
      const createDto = {
        name: 'Vegetables',
        description: 'Fresh seasonal vegetables.',
      };

      adminService.createCategory.mockResolvedValue(
        category,
      );

      const result = await controller.createCategory(
        createDto,
      );

      expect(
        adminService.createCategory,
      ).toHaveBeenCalledWith(createDto);

      expect(result).toEqual(category);
    });

    it('should propagate a duplicate category error', async () => {
      adminService.createCategory.mockRejectedValue(
        new ConflictException(
          'A category with this name already exists.',
        ),
      );

      await expect(
        controller.createCategory({
          name: 'Vegetables',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should propagate an invalid category name error', async () => {
      adminService.createCategory.mockRejectedValue(
        new BadRequestException(
          'Category name is required.',
        ),
      );

      await expect(
        controller.createCategory({
          name: '   ',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // Test category update requests.
  describe('updateCategory', () => {
    it('should forward the category identifier and update data', async () => {
      const updateDto = {
        name: 'Seasonal Vegetables',
        description: 'Locally grown seasonal produce.',
      };

      const updatedCategory = {
        ...category,
        ...updateDto,
      };

      adminService.updateCategory.mockResolvedValue(
        updatedCategory,
      );

      const result = await controller.updateCategory(
        categoryId,
        updateDto,
      );

      expect(
        adminService.updateCategory,
      ).toHaveBeenCalledWith(
        categoryId,
        updateDto,
      );

      expect(result).toEqual(updatedCategory);
    });

    it('should propagate an error for a nonexistent category', async () => {
      adminService.updateCategory.mockRejectedValue(
        new NotFoundException('Category not found.'),
      );

      await expect(
        controller.updateCategory(categoryId, {
          name: 'Seasonal Vegetables',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should propagate a duplicate category name error', async () => {
      adminService.updateCategory.mockRejectedValue(
        new ConflictException(
          'A category with this name already exists.',
        ),
      );

      await expect(
        controller.updateCategory(categoryId, {
          name: 'Fruits',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should propagate an error when no category changes are provided', async () => {
      adminService.updateCategory.mockRejectedValue(
        new BadRequestException(
          'No category changes were provided.',
        ),
      );

      await expect(
        controller.updateCategory(categoryId, {}),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // Test category deletion requests.
  describe('deleteCategory', () => {
    it('should forward a category deletion request', async () => {
      const deleteResult = {
        message: 'Category deleted successfully.',
      };

      adminService.deleteCategory.mockResolvedValue(
        deleteResult,
      );

      const result = await controller.deleteCategory(
        categoryId,
      );

      expect(
        adminService.deleteCategory,
      ).toHaveBeenCalledWith(categoryId);

      expect(result).toEqual(deleteResult);
    });

    it('should propagate an error for a nonexistent category', async () => {
      adminService.deleteCategory.mockRejectedValue(
        new NotFoundException('Category not found.'),
      );

      await expect(
        controller.deleteCategory(categoryId),
      ).rejects.toThrow(NotFoundException);
    });

    it('should propagate an error when a category contains product listings', async () => {
      adminService.deleteCategory.mockRejectedValue(
        new ConflictException(
          'Cannot delete a category containing product listings.',
        ),
      );

      await expect(
        controller.deleteCategory(categoryId),
      ).rejects.toThrow(ConflictException);
    });
  });
});

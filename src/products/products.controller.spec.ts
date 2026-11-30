
import { Test, TestingModule } from '@nestjs/testing';
import {
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';
import { AuthService } from '../auth/auth.service.js';

describe('ProductsController', () => {
  let controller: ProductsController;

  // Mock product service methods to isolate controller behaviour
  // from business logic and database operations.
  const productsService = {
    findAll: vi.fn(),
    findOne: vi.fn(),
    findMine: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    uploadImage: vi.fn(),
    removeImage: vi.fn(),
  };

  // Mock authentication without generating or verifying real JWTs.
  const authService = {
    getCurrentUser: vi.fn(),
  };

  // Sample accounts representing the three registered user roles.
  const producer = {
    id: 'user-1',
    role: 'PRODUCER',
  };

  const restaurant = {
    id: 'user-2',
    role: 'RESTAURANT',
  };

  const admin = {
    id: 'user-3',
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

  // Sample product returned by the mocked product service.
  const product = {
    id: 'product-1',
    name: 'Fresh Tomatoes',
    price: 2.80,
    unit: 'kg',
    available_quantity: 100,
  };

  // Sample input data for creating a product listing.
  const createDto = {
    categoryId: 'category-1',
    name: 'Fresh Tomatoes',
    description: 'Locally grown tomatoes',
    price: 2.80,
    unit: 'kg',
    quality: 'HIGH',
    availableQuantity: 100,
    availableFrom: '2026-11-01',
    availableUntil: '2026-12-31',
  };

  beforeEach(async () => {
    // Reset mock implementations and call history
    // to ensure that each test runs independently.
    vi.resetAllMocks();

    // Initialize the controller with mocked product
    // and authentication service dependencies.
    const module: TestingModule =
      await Test.createTestingModule({
        controllers: [ProductsController],
        providers: [
          {
            provide: ProductsService,
            useValue: productsService,
          },
          {
            provide: AuthService,
            useValue: authService,
          },
        ],
      }).compile();

    controller = module.get<ProductsController>(
      ProductsController,
    );
  });

  // Verify that the controller is initialized successfully.
  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  // Test public access to marketplace product listings.
  describe('findAll', () => {
    it('should allow public access to available products', async () => {
      productsService.findAll.mockResolvedValue([product]);

      const result = await controller.findAll();

      // Browsing the marketplace does not require authentication.
      expect(productsService.findAll).toHaveBeenCalledOnce();
      expect(authService.getCurrentUser).not.toHaveBeenCalled();
      expect(result).toEqual([product]);
    });
  });

  // Test public access to individual product details.
  describe('findOne', () => {
    it('should allow public access to product details', async () => {
      productsService.findOne.mockResolvedValue(product);

      const result = await controller.findOne('product-1');

      // Verify that the requested product ID is forwarded
      // to the service without requiring authentication.
      expect(productsService.findOne).toHaveBeenCalledWith(
        'product-1',
      );

      expect(authService.getCurrentUser).not.toHaveBeenCalled();
      expect(result).toEqual(product);
    });
  });

  // Test access to the authenticated producer's own listings.
  describe('findMine', () => {
    it('should return listings for an authenticated producer', async () => {
      authService.getCurrentUser.mockResolvedValue(producer);
      productsService.findMine.mockResolvedValue([product]);

      const result = await controller.findMine(
        authenticatedRequest,
      );

      // Verify that the access token is extracted from the cookie.
      expect(authService.getCurrentUser).toHaveBeenCalledWith(
        'test-token',
      );

      // The producer identity must come from the authenticated user.
      expect(productsService.findMine).toHaveBeenCalledWith(
        'user-1',
      );

      expect(result).toEqual([product]);
    });

    it('should reject an unauthenticated user', async () => {
      await expect(
        controller.findMine(guestRequest),
      ).rejects.toThrow(UnauthorizedException);

      // Unauthenticated requests must not reach the product service.
      expect(productsService.findMine).not.toHaveBeenCalled();
    });

    it('should reject a restaurant user', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      await expect(
        controller.findMine(authenticatedRequest),
      ).rejects.toThrow(ForbiddenException);

      expect(productsService.findMine).not.toHaveBeenCalled();
    });
  });

  // Test product creation and producer-only access restrictions.
  describe('create', () => {
    it('should allow an authenticated producer to create a product', async () => {
      authService.getCurrentUser.mockResolvedValue(producer);
      productsService.create.mockResolvedValue(product);

      const result = await controller.create(
        authenticatedRequest,
        createDto,
      );

      // Verify that the authenticated producer ID and submitted
      // product data are passed to the service.
      expect(productsService.create).toHaveBeenCalledWith(
        'user-1',
        createDto,
      );

      expect(result).toEqual(product);
    });

    it('should prevent guests from creating products', async () => {
      await expect(
        controller.create(guestRequest, createDto),
      ).rejects.toThrow(UnauthorizedException);

      expect(productsService.create).not.toHaveBeenCalled();
    });

    it('should prevent restaurants from creating products', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      await expect(
        controller.create(authenticatedRequest, createDto),
      ).rejects.toThrow(ForbiddenException);

      expect(productsService.create).not.toHaveBeenCalled();
    });

    it('should prevent administrators from creating products', async () => {
      authService.getCurrentUser.mockResolvedValue(admin);

      // Administrator privileges do not grant access
      // to producer-specific listing creation.
      await expect(
        controller.create(authenticatedRequest, createDto),
      ).rejects.toThrow(ForbiddenException);

      expect(productsService.create).not.toHaveBeenCalled();
    });

    it('should reject an invalid or expired access token', async () => {
      // Simulate authentication failure caused by an invalid token.
      authService.getCurrentUser.mockRejectedValue(
        new UnauthorizedException('Invalid access token.'),
      );

      await expect(
        controller.create(authenticatedRequest, createDto),
      ).rejects.toThrow(UnauthorizedException);

      expect(productsService.create).not.toHaveBeenCalled();
    });
  });

  // Test product updates and access restrictions.
  describe('update', () => {
    it('should allow an authenticated producer to update a product', async () => {
      authService.getCurrentUser.mockResolvedValue(producer);

      // Simulate changes to the product price and available quantity.
      const updateDto = {
        price: 3.20,
        availableQuantity: 150,
      };

      const updatedProduct = {
        ...product,
        price: 3.20,
        available_quantity: 150,
      };

      productsService.update.mockResolvedValue(updatedProduct);

      const result = await controller.update(
        authenticatedRequest,
        'product-1',
        updateDto,
      );

      // Forward the authenticated user ID, product ID
      // and updated fields to the product service.
      expect(productsService.update).toHaveBeenCalledWith(
        'user-1',
        'product-1',
        updateDto,
      );

      expect(result).toEqual(updatedProduct);
    });

    it('should prevent guests from updating products', async () => {
      await expect(
        controller.update(guestRequest, 'product-1', {
          price: 3.20,
        }),
      ).rejects.toThrow(UnauthorizedException);

      expect(productsService.update).not.toHaveBeenCalled();
    });

    it('should prevent restaurants from updating products', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      await expect(
        controller.update(authenticatedRequest, 'product-1', {
          price: 3.20,
        }),
      ).rejects.toThrow(ForbiddenException);

      expect(productsService.update).not.toHaveBeenCalled();
    });
  });

  // Test product removal and producer-only access restrictions.
  describe('remove', () => {
    it('should allow an authenticated producer to remove a product', async () => {
      authService.getCurrentUser.mockResolvedValue(producer);

      // Simulate the result of soft deletion performed by the service.
      const removedProduct = {
        ...product,
        is_active: false,
        is_hidden: true,
      };

      productsService.remove.mockResolvedValue(removedProduct);

      const result = await controller.remove(
        authenticatedRequest,
        'product-1',
      );

      // Forward the authenticated user ID and product ID
      // so that the service can enforce ownership restrictions.
      expect(productsService.remove).toHaveBeenCalledWith(
        'user-1',
        'product-1',
      );

      expect(result).toEqual(removedProduct);
    });

    it('should prevent guests from removing products', async () => {
      await expect(
        controller.remove(guestRequest, 'product-1'),
      ).rejects.toThrow(UnauthorizedException);

      expect(productsService.remove).not.toHaveBeenCalled();
    });

    it('should prevent restaurants from removing products', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      await expect(
        controller.remove(authenticatedRequest, 'product-1'),
      ).rejects.toThrow(ForbiddenException);

      expect(productsService.remove).not.toHaveBeenCalled();
    });
  });

  // Test image upload delegation and access restrictions.
  describe('uploadImage', () => {
    // Minimal mock file containing a JPEG signature.
    // No actual image file is uploaded or stored during these tests.
    const imageFile = {
      originalname: 'tomatoes.jpg',
      mimetype: 'image/jpeg',
      buffer: Buffer.from([0xff, 0xd8, 0xff]),
      size: 3,
    } as Express.Multer.File;

    it('should forward an authenticated producer image upload', async () => {
      authService.getCurrentUser.mockResolvedValue(producer);

      // Simulate the image record returned by the product service.
      const uploadedImage = {
        id: 'image-1',
        image_url: '/uploads/products/tomatoes.jpg',
        is_cover: true,
      };

      productsService.uploadImage.mockResolvedValue(uploadedImage);

      const result = await controller.uploadImage(
        authenticatedRequest,
        'product-1',
        imageFile,
      );

      // Verify that the uploaded file and associated identifiers
      // are forwarded correctly to the product service.
      expect(productsService.uploadImage).toHaveBeenCalledWith(
        'user-1',
        'product-1',
        imageFile,
      );

      expect(result).toEqual(uploadedImage);
    });

    it('should prevent guests from uploading images', async () => {
      await expect(
        controller.uploadImage(
          guestRequest,
          'product-1',
          imageFile,
        ),
      ).rejects.toThrow(UnauthorizedException);

      expect(productsService.uploadImage).not.toHaveBeenCalled();
    });

    it('should prevent restaurants from uploading images', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      await expect(
        controller.uploadImage(
          authenticatedRequest,
          'product-1',
          imageFile,
        ),
      ).rejects.toThrow(ForbiddenException);

      expect(productsService.uploadImage).not.toHaveBeenCalled();
    });
  });

  // Test image removal delegation and access restrictions.
  describe('removeImage', () => {
    it('should forward an authenticated producer image removal', async () => {
      authService.getCurrentUser.mockResolvedValue(producer);

      const response = {
        message: 'Image removed successfully.',
      };

      productsService.removeImage.mockResolvedValue(response);

      const result = await controller.removeImage(
        authenticatedRequest,
        'product-1',
        'image-1',
      );

      // Verify that both the product ID and image ID are passed
      // together with the authenticated producer's identity.
      expect(productsService.removeImage).toHaveBeenCalledWith(
        'user-1',
        'product-1',
        'image-1',
      );

      expect(result).toEqual(response);
    });

    it('should prevent guests from removing images', async () => {
      await expect(
        controller.removeImage(
          guestRequest,
          'product-1',
          'image-1',
        ),
      ).rejects.toThrow(UnauthorizedException);

      expect(productsService.removeImage).not.toHaveBeenCalled();
    });

    it('should prevent restaurants from removing images', async () => {
      authService.getCurrentUser.mockResolvedValue(restaurant);

      await expect(
        controller.removeImage(
          authenticatedRequest,
          'product-1',
          'image-1',
        ),
      ).rejects.toThrow(ForbiddenException);

      expect(productsService.removeImage).not.toHaveBeenCalled();
    });
  });
});

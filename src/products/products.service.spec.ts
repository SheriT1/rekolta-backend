
import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProductsService } from './products.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('ProductsService', () => {
  let service: ProductsService;

  // Mock Prisma methods to test the service independently
  // of the actual PostgreSQL database.
  const prisma = {
    producer_profiles: {
      findUnique: vi.fn(),
    },
    categories: {
      findUnique: vi.fn(),
    },
    product_listings: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  };

  // Sample producer profile used throughout the tests.
  const producer = {
    id: 'producer-1',
    user_id: 'user-1',
    business_name: 'Green Harvest Farm',
  };

  // Sample product representing a stored database record.
  const product = {
    id: 'product-1',
    producer_id: 'producer-1',
    category_id: 'category-1',
    name: 'Fresh Tomatoes',
    description: 'Locally grown tomatoes',
    price: 2.80,
    unit: 'kg',
    quality: 'HIGH',
    available_quantity: 100,
    available_from: new Date('2026-11-01'),
    available_until: new Date('2026-12-31'),
    is_active: true,
    is_hidden: false,
  };

  // Sample input data submitted when creating a product listing.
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

    // Initialize the NestJS testing module using the mocked
    // Prisma dependency instead of a real database connection.
    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          ProductsService,
          {
            provide: PrismaService,
            useValue: prisma,
          },
        ],
      }).compile();

    service = module.get<ProductsService>(ProductsService);
  });

  // Verify that the service is initialized successfully.
  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // Test the retrieval of publicly available marketplace products.
  describe('findAll', () => {
    it('should query only currently available products', async () => {
      prisma.product_listings.findMany.mockResolvedValue([product]);

      const result = await service.findAll();

      // Normalize the current date to midnight UTC,
      // matching the service's availability date comparison.
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);

      // Public listings must be active, visible, in stock
      // and within their specified availability period.
      expect(prisma.product_listings.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            is_active: true,
            is_hidden: false,
            available_quantity: { gt: 0 },
            available_from: { lte: today },
            available_until: { gte: today },
          },
        }),
      );

      expect(result).toEqual([product]);
    });

    it('should return an empty array when no products are available', async () => {
      prisma.product_listings.findMany.mockResolvedValue([]);

      const result = await service.findAll();

      expect(result).toEqual([]);
    });
  });

  // Test individual product retrieval and related producer information.
  describe('findOne', () => {
    it('should return an existing available product', async () => {
      prisma.product_listings.findFirst.mockResolvedValue(product);

      const result = await service.findOne('product-1');

      expect(result).toEqual(product);

      // Verify that the requested product ID and visibility
      // restrictions are included in the database query.
      expect(prisma.product_listings.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: 'product-1',
            is_active: true,
            is_hidden: false,
            available_quantity: { gt: 0 },
          }),
        }),
      );
    });

    it('should request the producer description', async () => {
      prisma.product_listings.findFirst.mockResolvedValue(product);

      await service.findOne('product-1');

      // The product details page requires producer information
      // for its About Producer section.
      expect(prisma.product_listings.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          include: expect.objectContaining({
            producer_profiles: {
              select: {
                business_name: true,
                city: true,
                description: true,
              },
            },
          }),
        }),
      );
    });

    it('should reject a nonexistent or unavailable product', async () => {
      prisma.product_listings.findFirst.mockResolvedValue(null);

      await expect(
        service.findOne('nonexistent-product'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // Test the retrieval of listings owned by the current producer.
  describe('findMine', () => {
    it('should return products belonging to the current producer', async () => {
      prisma.producer_profiles.findUnique.mockResolvedValue(producer);
      prisma.product_listings.findMany.mockResolvedValue([product]);

      const result = await service.findMine('user-1');

      // Unlike the public marketplace, producers can retrieve
      // their own expired, upcoming and out-of-stock listings.
      expect(prisma.product_listings.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            producer_id: 'producer-1',
            is_hidden: false,
          },
        }),
      );

      expect(result).toEqual([product]);
    });

    it('should reject a user without a producer profile', async () => {
      prisma.producer_profiles.findUnique.mockResolvedValue(null);

      await expect(
        service.findMine('unknown-user'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // Test product creation, input validation and data normalization.
  describe('create', () => {
    beforeEach(() => {
      // Provide a valid producer and category by default.
      prisma.producer_profiles.findUnique.mockResolvedValue(producer);

      prisma.categories.findUnique.mockResolvedValue({
        id: 'category-1',
        name: 'Vegetables',
      });
    });

    it('should create a valid product listing', async () => {
      prisma.product_listings.create.mockResolvedValue(product);

      const result = await service.create('user-1', createDto);

      // Verify that input fields are mapped correctly to the
      // database schema and new listings are active and visible.
      expect(prisma.product_listings.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            producer_id: 'producer-1',
            category_id: 'category-1',
            name: 'Fresh Tomatoes',
            description: 'Locally grown tomatoes',
            price: 2.80,
            unit: 'kg',
            quality: 'HIGH',
            available_quantity: 100,
            available_from: new Date('2026-11-01'),
            available_until: new Date('2026-12-31'),
            is_active: true,
            is_hidden: false,
          },
        }),
      );

      expect(result).toEqual(product);
    });

    it('should reject creation without a producer profile', async () => {
      prisma.producer_profiles.findUnique.mockResolvedValue(null);

      await expect(
        service.create('unknown-user', createDto),
      ).rejects.toThrow(NotFoundException);

      // No database record should be created when validation fails.
      expect(prisma.product_listings.create).not.toHaveBeenCalled();
    });

    it('should reject an invalid product category', async () => {
      prisma.categories.findUnique.mockResolvedValue(null);

      await expect(
        service.create('user-1', createDto),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.product_listings.create).not.toHaveBeenCalled();
    });

    it('should reject an end date before the start date', async () => {
      // The availability period must be chronologically valid.
      await expect(
        service.create('user-1', {
          ...createDto,
          availableFrom: '2026-12-31',
          availableUntil: '2026-11-01',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.product_listings.create).not.toHaveBeenCalled();
    });

    it('should reject an invalid availability date', async () => {
      await expect(
        service.create('user-1', {
          ...createDto,
          availableFrom: 'invalid-date',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.product_listings.create).not.toHaveBeenCalled();
    });

    it('should trim unnecessary whitespace from product information', async () => {
      prisma.product_listings.create.mockResolvedValue(product);

      await service.create('user-1', {
        ...createDto,
        name: '  Fresh Tomatoes  ',
        description: '  Locally grown tomatoes  ',
        unit: '  kg  ',
      });

      // Verify that text fields are normalized before storage.
      expect(prisma.product_listings.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            name: 'Fresh Tomatoes',
            description: 'Locally grown tomatoes',
            unit: 'kg',
          }),
        }),
      );
    });
  });

  // Test product updates, ownership restrictions and validation.
  describe('update', () => {
    beforeEach(() => {
      // Simulate an existing product owned by the current producer.
      prisma.producer_profiles.findUnique.mockResolvedValue(producer);
      prisma.product_listings.findUnique.mockResolvedValue(product);
    });

    it('should allow a producer to update an owned product', async () => {
      const updatedProduct = {
        ...product,
        price: 3.20,
        available_quantity: 150,
      };

      prisma.product_listings.update.mockResolvedValue(updatedProduct);

      const result = await service.update('user-1', 'product-1', {
        price: 3.20,
        availableQuantity: 150,
      });

      // Verify that the requested price and quantity changes
      // are passed to the database update operation.
      expect(prisma.product_listings.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'product-1',
          },
          data: expect.objectContaining({
            price: 3.20,
            available_quantity: 150,
          }),
        }),
      );

      expect(result).toEqual(updatedProduct);
    });

    it('should prevent editing another producer product', async () => {
      // Simulate a listing owned by a different producer.
      prisma.product_listings.findUnique.mockResolvedValue({
        ...product,
        producer_id: 'producer-2',
      });

      await expect(
        service.update('user-1', 'product-1', {
          price: 3.20,
        }),
      ).rejects.toThrow(ForbiddenException);

      // Unauthorized changes must not reach the database.
      expect(prisma.product_listings.update).not.toHaveBeenCalled();
    });

    it('should reject an update to a nonexistent product', async () => {
      prisma.product_listings.findUnique.mockResolvedValue(null);

      await expect(
        service.update('user-1', 'unknown-product', {
          price: 3.20,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.product_listings.update).not.toHaveBeenCalled();
    });

    it('should reject invalid updated availability dates', async () => {
      // Validate the new end date against the existing start date.
      await expect(
        service.update('user-1', 'product-1', {
          availableUntil: '2026-10-01',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.product_listings.update).not.toHaveBeenCalled();
    });

    it('should reject an invalid updated category', async () => {
      prisma.categories.findUnique.mockResolvedValue(null);

      await expect(
        service.update('user-1', 'product-1', {
          categoryId: 'unknown-category',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.product_listings.update).not.toHaveBeenCalled();
    });
  });

  // Test product removal and ownership restrictions.
  describe('remove', () => {
    beforeEach(() => {
      prisma.producer_profiles.findUnique.mockResolvedValue(producer);
      prisma.product_listings.findUnique.mockResolvedValue(product);
    });

    it('should deactivate and hide an owned product', async () => {
      const removedProduct = {
        ...product,
        is_active: false,
        is_hidden: true,
      };

      prisma.product_listings.update.mockResolvedValue(removedProduct);

      const result = await service.remove('user-1', 'product-1');

      // Product removal uses soft deletion rather than
      // permanently deleting the database record.
      expect(prisma.product_listings.update).toHaveBeenCalledWith({
        where: {
          id: 'product-1',
        },
        data: {
          is_active: false,
          is_hidden: true,
        },
      });

      expect(result).toEqual(removedProduct);
    });

    it('should prevent deleting another producer product', async () => {
      // Simulate an attempt to remove another producer's listing.
      prisma.product_listings.findUnique.mockResolvedValue({
        ...product,
        producer_id: 'producer-2',
      });

      await expect(
        service.remove('user-1', 'product-1'),
      ).rejects.toThrow(ForbiddenException);

      expect(prisma.product_listings.update).not.toHaveBeenCalled();
    });

    it('should reject deletion of a nonexistent product', async () => {
      prisma.product_listings.findUnique.mockResolvedValue(null);

      await expect(
        service.remove('user-1', 'unknown-product'),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.product_listings.update).not.toHaveBeenCalled();
    });
  });
});

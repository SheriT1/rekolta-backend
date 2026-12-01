
import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { FavoritesService } from './favorites.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('FavoritesService', () => {
  let service: FavoritesService;

  // Mock database operations used by the favorites feature.
  const prisma = {
    restaurant_profiles: {
      findUnique: vi.fn(),
    },
    product_listings: {
      findFirst: vi.fn(),
    },
    favorites: {
      findMany: vi.fn(),
      createMany: vi.fn(),
      deleteMany: vi.fn(),
    },
  };

  const userId = 'restaurant-user-1';
  const restaurantId = 'restaurant-1';
  const productId = 'product-1';

  // Sample restaurant profile.
  const restaurant = {
    id: restaurantId,
  };

  // Sample product listing containing related marketplace information.
  const product = {
    id: productId,
    name: 'Fresh Tomatoes',
    price: '2.80',
    unit: 'kg',
    quality: 'HIGH',
    available_quantity: 100,
    available_from: new Date('2026-11-01'),
    available_until: new Date('2026-12-31'),
    is_active: true,
    is_hidden: false,
    categories: {
      id: 'category-1',
      name: 'Vegetables',
    },
    producer_profiles: {
      business_name: 'Green Harvest Farm',
      city: 'Sandanski',
    },
    product_images: [],
  };

  // Sample favorite record connecting a restaurant to a product.
  const favorite = {
    restaurant_id: restaurantId,
    product_listing_id: productId,
    created_at: new Date('2026-11-20'),
    product_listings: product,
  };

  beforeEach(async () => {
    // Reset mock implementations and call history between tests.
    vi.resetAllMocks();

    // Fix the current date for predictable availability checks.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-29T09:00:00.000Z'));

    // Provide valid restaurant and product records by default.
    prisma.restaurant_profiles.findUnique.mockResolvedValue(
      restaurant,
    );

    prisma.product_listings.findFirst.mockResolvedValue({
      id: productId,
    });

    prisma.favorites.findMany.mockResolvedValue([favorite]);

    prisma.favorites.createMany.mockResolvedValue({
      count: 1,
    });

    prisma.favorites.deleteMany.mockResolvedValue({
      count: 1,
    });

    // Initialize the service with the mocked Prisma dependency.
    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          FavoritesService,
          {
            provide: PrismaService,
            useValue: prisma,
          },
        ],
      }).compile();

    service = module.get<FavoritesService>(FavoritesService);
  });

  afterEach(() => {
    // Restore the real system clock after each test.
    vi.useRealTimers();
  });

  // Verify that the service is initialized successfully.
  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // Test retrieval of a restaurant's saved product listings.
  describe('findAll', () => {
    it('should return the products saved by the authenticated restaurant', async () => {
      const result = await service.findAll(userId);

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

      // Retrieve only the restaurant's own favorites.
      // Hidden and inactive listings must be excluded.
      expect(
        prisma.favorites.findMany,
      ).toHaveBeenCalledWith({
        where: {
          restaurant_id: restaurantId,
          product_listings: {
            is_hidden: false,
            is_active: true,
          },
        },
        include: {
          product_listings: {
            include: {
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
              product_images: {
                orderBy: {
                  sort_order: 'asc',
                },
              },
            },
          },
        },
        orderBy: {
          created_at: 'desc',
        },
      });

      // Return product listings rather than favorite records.
      expect(result).toEqual([product]);
    });

    it('should return an empty array when the restaurant has no favorites', async () => {
      prisma.favorites.findMany.mockResolvedValue([]);

      const result = await service.findAll(userId);

      expect(result).toEqual([]);
    });

    it('should retain expired products in existing favorites', async () => {
      const expiredProduct = {
        ...product,
        available_until: new Date('2026-11-20'),
      };

      prisma.favorites.findMany.mockResolvedValue([
        {
          ...favorite,
          product_listings: expiredProduct,
        },
      ]);

      const result = await service.findAll(userId);

      // Expired products remain saved so restaurants can
      // access them again if their availability is extended.
      expect(result).toEqual([expiredProduct]);
    });

    it('should retain out-of-stock products in existing favorites', async () => {
      const unavailableProduct = {
        ...product,
        available_quantity: 0,
      };

      prisma.favorites.findMany.mockResolvedValue([
        {
          ...favorite,
          product_listings: unavailableProduct,
        },
      ]);

      const result = await service.findAll(userId);

      // Temporary stock shortages must not remove saved products.
      expect(result).toEqual([unavailableProduct]);
    });

    it('should reject a user without a restaurant profile', async () => {
      prisma.restaurant_profiles.findUnique.mockResolvedValue(
        null,
      );

      await expect(
        service.findAll(userId),
      ).rejects.toThrow(NotFoundException);

      // Favorites must not be retrieved without a valid profile.
      expect(
        prisma.favorites.findMany,
      ).not.toHaveBeenCalled();
    });
  });

  // Test adding available products to favorites.
  describe('add', () => {
    it('should add an available product to the restaurant favorites', async () => {
      const result = await service.add(userId, productId);

      expect(
        prisma.favorites.createMany,
      ).toHaveBeenCalledWith({
        data: [
          {
            restaurant_id: restaurantId,
            product_listing_id: productId,
          },
        ],
        skipDuplicates: true,
      });

      expect(result).toEqual({
        message: 'Product added to favorites.',
        isFavorite: true,
      });
    });

    it('should check product availability before adding a favorite', async () => {
      await service.add(userId, productId);

      const today = new Date('2026-11-29T00:00:00.000Z');

      // Only active, visible and in-stock products within
      // their availability period can be added to favorites.
      expect(
        prisma.product_listings.findFirst,
      ).toHaveBeenCalledWith({
        where: {
          id: productId,
          is_active: true,
          is_hidden: false,
          available_quantity: {
            gt: 0,
          },
          available_from: {
            lte: today,
          },
          available_until: {
            gte: today,
          },
        },
        select: {
          id: true,
        },
      });

      // Availability must be checked before creating the favorite.
      expect(
        prisma.product_listings.findFirst.mock.invocationCallOrder[0],
      ).toBeLessThan(
        prisma.favorites.createMany.mock.invocationCallOrder[0],
      );
    });

    it('should reject an unavailable or nonexistent product', async () => {
      // Simulate a product that does not satisfy
      // the availability and visibility restrictions.
      prisma.product_listings.findFirst.mockResolvedValue(
        null,
      );

      await expect(
        service.add(userId, productId),
      ).rejects.toThrow('Product is not available.');

      expect(
        prisma.favorites.createMany,
      ).not.toHaveBeenCalled();
    });

    it('should handle adding an already saved product without an error', async () => {
      // Simulate Prisma skipping an existing favorite record.
      prisma.favorites.createMany.mockResolvedValue({
        count: 0,
      });

      const result = await service.add(userId, productId);

      expect(
        prisma.favorites.createMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          skipDuplicates: true,
        }),
      );

      // Repeated addition must preserve the favorite state.
      expect(result).toEqual({
        message: 'Product added to favorites.',
        isFavorite: true,
      });
    });

    it('should prevent adding favorites without a restaurant profile', async () => {
      prisma.restaurant_profiles.findUnique.mockResolvedValue(
        null,
      );

      await expect(
        service.add(userId, productId),
      ).rejects.toThrow(NotFoundException);

      expect(
        prisma.product_listings.findFirst,
      ).not.toHaveBeenCalled();

      expect(
        prisma.favorites.createMany,
      ).not.toHaveBeenCalled();
    });
  });

  // Test removal of products from restaurant favorites.
  describe('remove', () => {
    it('should remove a product from the restaurant favorites', async () => {
      const result = await service.remove(userId, productId);

      // Restrict deletion to the authenticated restaurant
      // and the selected product listing.
      expect(
        prisma.favorites.deleteMany,
      ).toHaveBeenCalledWith({
        where: {
          restaurant_id: restaurantId,
          product_listing_id: productId,
        },
      });

      expect(result).toEqual({
        message: 'Product removed from favorites.',
        isFavorite: false,
      });
    });

    it('should allow removal without checking product availability', async () => {
      prisma.product_listings.findFirst.mockResolvedValue(
        null,
      );

      const result = await service.remove(userId, productId);

      // Restaurants must be able to remove unavailable
      // products from their saved favorites.
      expect(
        prisma.product_listings.findFirst,
      ).not.toHaveBeenCalled();

      expect(
        prisma.favorites.deleteMany,
      ).toHaveBeenCalledOnce();

      expect(result.isFavorite).toBe(false);
    });

    it('should handle removal of a product that is not saved', async () => {
      // Simulate a deletion that finds no matching favorite record.
      prisma.favorites.deleteMany.mockResolvedValue({
        count: 0,
      });

      const result = await service.remove(userId, productId);

      // Repeated removal must preserve the non-favorite state.
      expect(result).toEqual({
        message: 'Product removed from favorites.',
        isFavorite: false,
      });
    });

    it('should prevent removal without a restaurant profile', async () => {
      prisma.restaurant_profiles.findUnique.mockResolvedValue(
        null,
      );

      await expect(
        service.remove(userId, productId),
      ).rejects.toThrow(NotFoundException);

      expect(
        prisma.favorites.deleteMany,
      ).not.toHaveBeenCalled();
    });
  });
});

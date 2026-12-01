
import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { RecommendationsService } from './recommendations.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('RecommendationsService', () => {
  let service: RecommendationsService;

  // Mock Prisma methods to test the recommendation algorithm
  // independently of the actual PostgreSQL database.
  const prisma = {
    restaurant_profiles: {
      findUnique: vi.fn(),
    },
    product_listings: {
      findMany: vi.fn(),
    },
  };

  // Use fixed geographical coordinates to obtain predictable
  // distances when testing the Haversine formula.
  const restaurant = {
    latitude: 0,
    longitude: 0,
  };

  // Sample product containing the information required
  // by the recommendation algorithm.
  const product = {
    id: 'product-1',
    category_id: 'category-1',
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
      city: 'Sample City',
      latitude: 0,
      longitude: 1,
    },
    product_images: [],
  };

  // Create product variations for testing individual ranking criteria.
  // All other product attributes remain unchanged.
  const makeProduct = (
    id: string,
    price: string,
    quality: string,
    latitude: number | null,
    longitude: number | null,
  ) => ({
    ...product,
    id,
    price,
    quality,
    producer_profiles: {
      ...product.producer_profiles,
      latitude,
      longitude,
    },
  });

  // Execute the public recommendation method using
  // consistent search parameters across the tests.
  const getRecommendations = () =>
    service.getRecommendations(
      'restaurant-user-1',
      'category-1',
      'Fresh Tomatoes',
      'kg',
      50,
    );

  beforeEach(async () => {
    // Reset mock implementations and call history between tests.
    vi.resetAllMocks();

    // Fix the system date to keep availability query tests
    // independent of the actual execution date.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-29T09:00:00.000Z'));

    // Provide a restaurant with valid geographical coordinates.
    prisma.restaurant_profiles.findUnique.mockResolvedValue(
      restaurant,
    );

    prisma.product_listings.findMany.mockResolvedValue([]);

    // Initialize the service with the mocked Prisma dependency.
    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          RecommendationsService,
          {
            provide: PrismaService,
            useValue: prisma,
          },
        ],
      }).compile();

    service = module.get<RecommendationsService>(
      RecommendationsService,
    );
  });

  afterEach(() => {
    // Restore the real system clock after each test.
    vi.useRealTimers();
  });

  // Verify that the service is initialized successfully.
  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // Test restaurant profile and geographical location requirements.
  describe('restaurant validation', () => {
    it('should reject a user without a restaurant profile', async () => {
      prisma.restaurant_profiles.findUnique.mockResolvedValue(null);

      await expect(
        getRecommendations(),
      ).rejects.toThrow(ForbiddenException);

      // Product retrieval must not occur without a valid profile.
      expect(
        prisma.product_listings.findMany,
      ).not.toHaveBeenCalled();
    });

    it('should reject a restaurant without latitude', async () => {
      prisma.restaurant_profiles.findUnique.mockResolvedValue({
        latitude: null,
        longitude: 23.73,
      });

      await expect(
        getRecommendations(),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.product_listings.findMany,
      ).not.toHaveBeenCalled();
    });

    it('should reject a restaurant without longitude', async () => {
      prisma.restaurant_profiles.findUnique.mockResolvedValue({
        latitude: 41.573,
        longitude: null,
      });

      await expect(
        getRecommendations(),
      ).rejects.toThrow(BadRequestException);

      expect(
        prisma.product_listings.findMany,
      ).not.toHaveBeenCalled();
    });

    it('should accept zero as a valid geographical coordinate', async () => {
      // Zero is a valid latitude or longitude and must not
      // be treated as a missing coordinate.
      prisma.product_listings.findMany.mockResolvedValue([
        product,
      ]);

      const result = await getRecommendations();

      expect(result).toHaveLength(1);

      expect(
        prisma.restaurant_profiles.findUnique,
      ).toHaveBeenCalledWith({
        where: {
          user_id: 'restaurant-user-1',
        },
        select: {
          latitude: true,
          longitude: true,
        },
      });
    });
  });

  // Test the database query used to retrieve eligible products.
  describe('product eligibility', () => {
    it('should query only products satisfying the recommendation criteria', async () => {
      await service.getRecommendations(
        'restaurant-user-1',
        'category-1',
        '  Fresh Tomatoes  ',
        '  kg  ',
        50,
      );

      const today = new Date('2026-11-29T00:00:00.000Z');

      // Verify category, product name, unit, quantity,
      // availability period and listing visibility restrictions.
      expect(
        prisma.product_listings.findMany,
      ).toHaveBeenCalledWith({
        where: {
          category_id: 'category-1',
          name: {
            equals: 'Fresh Tomatoes',
            mode: 'insensitive',
          },
          unit: {
            equals: 'kg',
            mode: 'insensitive',
          },
          is_active: true,
          is_hidden: false,
          available_quantity: {
            gte: 50,
          },
          available_from: {
            lte: today,
          },
          available_until: {
            gte: today,
          },
          producer_profiles: {
            latitude: {
              not: null,
            },
            longitude: {
              not: null,
            },
            users: {
              is_blocked: false,
            },
          },
        },
        include: {
          categories: true,
          producer_profiles: {
            select: {
              business_name: true,
              city: true,
              latitude: true,
              longitude: true,
            },
          },
          product_images: {
            orderBy: {
              sort_order: 'asc',
            },
          },
        },
      });
    });
  });

  // Test empty results and defensive handling of missing coordinates.
  describe('candidate selection', () => {
    it('should return an empty array when no eligible products exist', async () => {
      prisma.product_listings.findMany.mockResolvedValue([]);

      const result = await getRecommendations();

      expect(result).toEqual([]);
    });

    it('should exclude a producer without latitude', async () => {
      prisma.product_listings.findMany.mockResolvedValue([
        makeProduct('product-1', '2.80', 'HIGH', null, 1),
      ]);

      const result = await getRecommendations();

      expect(result).toEqual([]);
    });

    it('should exclude a producer without longitude', async () => {
      prisma.product_listings.findMany.mockResolvedValue([
        makeProduct('product-1', '2.80', 'HIGH', 0, null),
      ]);

      const result = await getRecommendations();

      expect(result).toEqual([]);
    });

    it('should rank only candidates with complete coordinates', async () => {
      prisma.product_listings.findMany.mockResolvedValue([
        makeProduct('invalid-product', '1.00', 'PREMIUM', null, 1),
        makeProduct('valid-product', '2.80', 'HIGH', 0, 1),
      ]);

      const result = await getRecommendations();

      // A product without complete coordinates must not
      // influence normalization or ranking positions.
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('valid-product');
      expect(result[0].priceScore).toBe(1);
      expect(result[0].rank).toBe(1);
    });
  });

  // Test geographical distance calculations using the Haversine formula.
  describe('distance calculation', () => {
    it('should calculate zero distance for identical coordinates', async () => {
      prisma.product_listings.findMany.mockResolvedValue([
        makeProduct('product-1', '2.80', 'HIGH', 0, 0),
      ]);

      const result = await getRecommendations();

      expect(result[0].distance).toBe(0);
    });

    it('should calculate the distance for one degree of longitude at the equator', async () => {
      prisma.product_listings.findMany.mockResolvedValue([
        makeProduct('product-1', '2.80', 'HIGH', 0, 1),
      ]);

      const result = await getRecommendations();

      // One degree of longitude at the equator corresponds
      // to approximately 111.195 kilometres.
      expect(result[0].distance).toBeCloseTo(111.195, 2);
    });

    it('should calculate the distance for one degree of latitude', async () => {
      prisma.product_listings.findMany.mockResolvedValue([
        makeProduct('product-1', '2.80', 'HIGH', 1, 0),
      ]);

      const result = await getRecommendations();

      expect(result[0].distance).toBeCloseTo(111.195, 2);
    });
  });

  // Test inverse min-max normalization of product prices.
  describe('price normalization', () => {
    it('should assign higher price scores to cheaper products', async () => {
      prisma.product_listings.findMany.mockResolvedValue([
        makeProduct('cheap', '2.00', 'HIGH', 0, 1),
        makeProduct('medium', '3.00', 'HIGH', 0, 1),
        makeProduct('expensive', '4.00', 'HIGH', 0, 1),
      ]);

      const result = await getRecommendations();

      // Inverse normalization assigns one to the minimum price,
      // zero to the maximum price and intermediate scores in between.
      expect(
        result.find((item) => item.id === 'cheap')?.priceScore,
      ).toBe(1);

      expect(
        result.find((item) => item.id === 'medium')?.priceScore,
      ).toBe(0.5);

      expect(
        result.find((item) => item.id === 'expensive')?.priceScore,
      ).toBe(0);
    });

    it('should assign a price score of one when all prices are equal', async () => {
      prisma.product_listings.findMany.mockResolvedValue([
        makeProduct('product-1', '3.00', 'HIGH', 0, 1),
        makeProduct('product-2', '3.00', 'HIGH', 0, 2),
      ]);

      const result = await getRecommendations();

      // Equal minimum and maximum values must not cause
      // division by zero during normalization.
      expect(
        result.every((item) => item.priceScore === 1),
      ).toBe(true);
    });
  });

  // Test inverse min-max normalization of geographical distances.
  describe('distance normalization', () => {
    it('should assign higher distance scores to closer producers', async () => {
      prisma.product_listings.findMany.mockResolvedValue([
        makeProduct('near', '3.00', 'HIGH', 0, 1),
        makeProduct('middle', '3.00', 'HIGH', 0, 2),
        makeProduct('far', '3.00', 'HIGH', 0, 3),
      ]);

      const result = await getRecommendations();

      expect(
        result.find((item) => item.id === 'near')?.distanceScore,
      ).toBeCloseTo(1);

      expect(
        result.find((item) => item.id === 'middle')?.distanceScore,
      ).toBeCloseTo(0.5);

      expect(
        result.find((item) => item.id === 'far')?.distanceScore,
      ).toBeCloseTo(0);
    });

    it('should assign a distance score of one when all distances are equal', async () => {
      prisma.product_listings.findMany.mockResolvedValue([
        makeProduct('product-1', '2.00', 'HIGH', 0, 1),
        makeProduct('product-2', '4.00', 'HIGH', 0, 1),
      ]);

      const result = await getRecommendations();

      expect(
        result.every((item) => item.distanceScore === 1),
      ).toBe(true);
    });
  });

  // Test the conversion of quality levels into numerical scores.
  describe('quality scoring', () => {
    // Parameterized tests verify each supported quality level,
    // case-insensitive handling and the fallback for unknown values.
    it.each([
      { quality: 'LOW', expected: 0 },
      { quality: 'STANDARD', expected: 1 / 3 },
      { quality: 'HIGH', expected: 2 / 3 },
      { quality: 'PREMIUM', expected: 1 },
      { quality: 'premium', expected: 1 },
      { quality: 'UNKNOWN', expected: 0 },
    ])(
      'should assign the correct score to $quality quality',
      async ({ quality, expected }) => {
        prisma.product_listings.findMany.mockResolvedValue([
          makeProduct('product-1', '3.00', quality, 0, 1),
        ]);

        const result = await getRecommendations();

        expect(result[0].qualityScore).toBeCloseTo(
          expected,
          10,
        );
      },
    );
  });

  // Test the final weighted recommendation score.
  describe('weighted scoring', () => {
    it('should calculate scores using the specified criterion weights', async () => {
      prisma.product_listings.findMany.mockResolvedValue([
        makeProduct('product-a', '2.00', 'HIGH', 0, 1),
        makeProduct('product-b', '3.00', 'PREMIUM', 0, 2),
        makeProduct('product-c', '4.00', 'STANDARD', 0, 3),
      ]);

      const result = await getRecommendations();

      const first = result.find(
        (item) => item.id === 'product-a',
      );

      const second = result.find(
        (item) => item.id === 'product-b',
      );

      const third = result.find(
        (item) => item.id === 'product-c',
      );

      // Price contributes 40%, quality contributes 35%
      // and geographical distance contributes 25%.
      //
      // Product A: 0.40(1) + 0.35(2/3) + 0.25(1)
      // Product B: 0.40(0.5) + 0.35(1) + 0.25(0.5)
      // Product C: 0.40(0) + 0.35(1/3) + 0.25(0)
      expect(first?.recommendationScore).toBeCloseTo(
        0.8833333333,
        8,
      );

      expect(second?.recommendationScore).toBeCloseTo(
        0.675,
        8,
      );

      expect(third?.recommendationScore).toBeCloseTo(
        0.1166666667,
        8,
      );

      // All normalized recommendation scores must remain
      // within the interval from zero to one.
      for (const item of result) {
        expect(item.recommendationScore).toBeGreaterThanOrEqual(0);
        expect(item.recommendationScore).toBeLessThanOrEqual(1);
      }
    });

    it('should calculate a valid score when only one product exists', async () => {
      prisma.product_listings.findMany.mockResolvedValue([
        makeProduct('product-1', '3.00', 'PREMIUM', 0, 1),
      ]);

      const result = await getRecommendations();

      // A single candidate has equal minimum and maximum
      // price and distance values, producing scores of one.
      expect(result).toHaveLength(1);
      expect(result[0].priceScore).toBe(1);
      expect(result[0].distanceScore).toBe(1);
      expect(result[0].qualityScore).toBe(1);
      expect(result[0].recommendationScore).toBeCloseTo(1);
      expect(result[0].rank).toBe(1);
    });
  });

  // Test ranking order and deterministic tie-breaking.
  describe('ranking', () => {
    it('should sort products by descending recommendation score', async () => {
      // Supply products in an intentionally unsorted order.
      prisma.product_listings.findMany.mockResolvedValue([
        makeProduct('product-c', '4.00', 'STANDARD', 0, 3),
        makeProduct('product-a', '2.00', 'HIGH', 0, 1),
        makeProduct('product-b', '3.00', 'PREMIUM', 0, 2),
      ]);

      const result = await getRecommendations();

      expect(result.map((item) => item.id)).toEqual([
        'product-a',
        'product-b',
        'product-c',
      ]);

      // Ranking positions must start at one and be consecutive.
      expect(result.map((item) => item.rank)).toEqual([
        1,
        2,
        3,
      ]);
    });

    it('should prefer the cheaper product when recommendation scores are equal', async () => {
      // Mock the final calculation to produce equal scores
      // and isolate the price tie-breaking rule.
      const scoreSpy = vi.spyOn(
        service as unknown as {
          calculateScore: (
            priceScore: number,
            qualityScore: number,
            distanceScore: number,
          ) => number;
        },
        'calculateScore',
      ).mockReturnValue(0.5);

      try {
        prisma.product_listings.findMany.mockResolvedValue([
          makeProduct('expensive', '4.00', 'HIGH', 0, 1),
          makeProduct('cheap', '2.00', 'HIGH', 0, 1),
        ]);

        const result = await getRecommendations();

        expect(result.map((item) => item.id)).toEqual([
          'cheap',
          'expensive',
        ]);
      } finally {
        scoreSpy.mockRestore();
      }
    });

    it('should prefer the closer producer when scores and prices are equal', async () => {
      // Isolate the distance tie-breaking rule by assigning
      // the same final recommendation score to both products.
      const scoreSpy = vi.spyOn(
        service as unknown as {
          calculateScore: (
            priceScore: number,
            qualityScore: number,
            distanceScore: number,
          ) => number;
        },
        'calculateScore',
      ).mockReturnValue(0.5);

      try {
        prisma.product_listings.findMany.mockResolvedValue([
          makeProduct('far', '3.00', 'HIGH', 0, 3),
          makeProduct('near', '3.00', 'HIGH', 0, 1),
        ]);

        const result = await getRecommendations();

        expect(result.map((item) => item.id)).toEqual([
          'near',
          'far',
        ]);
      } finally {
        scoreSpy.mockRestore();
      }
    });

    it('should use product identifiers when all ranking criteria are equal', async () => {
      prisma.product_listings.findMany.mockResolvedValue([
        makeProduct('product-c', '3.00', 'HIGH', 0, 1),
        makeProduct('product-a', '3.00', 'HIGH', 0, 1),
        makeProduct('product-b', '3.00', 'HIGH', 0, 1),
      ]);

      const result = await getRecommendations();

      // Identifier-based tie-breaking ensures deterministic
      // ranking when all preceding criteria are identical.
      expect(result.map((item) => item.id)).toEqual([
        'product-a',
        'product-b',
        'product-c',
      ]);

      expect(result.map((item) => item.rank)).toEqual([
        1,
        2,
        3,
      ]);
    });
  });
});

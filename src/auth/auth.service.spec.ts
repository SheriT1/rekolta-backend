
import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash, compare } from 'bcrypt';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { RegisterDto } from './dto/register.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { UpdateProfileDto } from './dto/update-profile.dto.js';

// Mock bcrypt to isolate authentication logic from
// computationally expensive password hashing operations.
vi.mock('bcrypt', () => ({
  hash: vi.fn(),
  compare: vi.fn(),
}));

describe('AuthService', () => {
  let service: AuthService;

  // Mock database operations used by authentication
  // and profile management.
  const prisma = {
    users: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    producer_profiles: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    restaurant_profiles: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  };

  // Mock JWT generation and verification.
  const jwtService = {
    signAsync: vi.fn(),
    verifyAsync: vi.fn(),
  };

  // Sample producer account stored in the database.
  const producerUser = {
    id: 'producer-user-1',
    email: 'producer@example.com',
    full_name: 'Sample Producer',
    password_hash: 'hashed-password',
    role: 'PRODUCER',
    is_blocked: false,
    created_at: new Date('2026-11-01'),
  };

  // Sample restaurant account.
  const restaurantUser = {
    ...producerUser,
    id: 'restaurant-user-1',
    email: 'restaurant@example.com',
    full_name: 'Sample Restaurant Owner',
    role: 'RESTAURANT',
  };

  // Sample administrator account.
  const adminUser = {
    ...producerUser,
    id: 'admin-user-1',
    email: 'admin@example.com',
    full_name: 'Sample Administrator',
    role: 'ADMIN',
  };

  // Sample producer profile containing business
  // information and geographical coordinates.
  const producerProfile = {
    id: 'producer-1',
    user_id: producerUser.id,
    business_name: 'Green Harvest Farm',
    phone: '0888123456',
    address: '10 Farm Street',
    city: 'Sandanski',
    description: 'A local family-owned farm.',
    latitude: 41.5667,
    longitude: 23.2833,
  };

  // Sample restaurant profile.
  const restaurantProfile = {
    id: 'restaurant-1',
    user_id: restaurantUser.id,
    restaurant_name: 'Olive Restaurant',
    phone: '0888654321',
    address: '20 Main Street',
    city: 'Gotse Delchev',
    latitude: 41.573,
    longitude: 23.73,
  };

  // Sample registration input containing surrounding whitespace
  // and uppercase email characters to test input normalization.
  const registerDto: RegisterDto = {
    email: '  Producer@Example.com  ',
    password: 'TestPassword123!',
    fullName: '  Sample Producer  ',
    role: 'PRODUCER',
    businessName: '  Green Harvest Farm  ',
    phone: '  0888123456  ',
    address: '  10 Farm Street  ',
    city: '  Sandanski  ',
  };

  const loginDto: LoginDto = {
    email: '  Producer@Example.com  ',
    password: 'TestPassword123!',
  };

  const accessToken = 'test-access-token';

  // Convert a database user into the public user representation
  // returned by login and authenticated user retrieval.
  const publicUser = (user: typeof producerUser) => ({
    id: user.id,
    email: user.email,
    fullName: user.full_name,
    role: user.role,
  });

  beforeEach(async () => {
    // Reset mock implementations and call history
    // to ensure independent test execution.
    vi.resetAllMocks();

    // Provide successful password hashing and comparison by default.
    vi.mocked(hash).mockResolvedValue('hashed-password' as never);
    vi.mocked(compare).mockResolvedValue(true as never);

    // Provide successful token generation and verification.
    jwtService.signAsync.mockResolvedValue(accessToken);

    jwtService.verifyAsync.mockResolvedValue({
      sub: producerUser.id,
      role: 'PRODUCER',
    });

    // Provide valid user and profile records by default.
    prisma.users.findUnique.mockResolvedValue(producerUser);

    prisma.producer_profiles.findUnique.mockResolvedValue(
      producerProfile,
    );

    prisma.restaurant_profiles.findUnique.mockResolvedValue(
      restaurantProfile,
    );

    // Execute transaction callbacks using the mocked Prisma client.
    // No actual database transactions are performed.
    prisma.$transaction.mockImplementation(
      async (callback: (tx: typeof prisma) => Promise<unknown>) =>
        callback(prisma),
    );

    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          AuthService,
          {
            provide: PrismaService,
            useValue: prisma,
          },
          {
            provide: JwtService,
            useValue: jwtService,
          },
        ],
      }).compile();

    service = module.get<AuthService>(AuthService);
  });

  // Verify that the service is initialized successfully.
  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // Test public registration and role-specific profile creation.
  describe('register', () => {
    beforeEach(() => {
      // Simulate an email address that is not already registered.
      prisma.users.findUnique.mockResolvedValue(null);
    });

    it('should register a producer with a producer profile', async () => {
      const createdUser = {
        id: producerUser.id,
        email: producerUser.email,
        full_name: producerUser.full_name,
        role: producerUser.role,
        created_at: producerUser.created_at,
      };

      prisma.users.create.mockResolvedValue(createdUser);

      const result = await service.register(registerDto);

      // Verify that email addresses are normalized
      // before checking for duplicate accounts.
      expect(prisma.users.findUnique).toHaveBeenCalledWith({
        where: {
          email: 'producer@example.com',
        },
      });

      // Verify that the password is hashed using 12 rounds.
      expect(hash).toHaveBeenCalledWith(
        registerDto.password,
        12,
      );

      // Store the hashed password and create the producer
      // profile together with the user account.
      expect(prisma.users.create).toHaveBeenCalledWith({
        data: {
          email: 'producer@example.com',
          password_hash: 'hashed-password',
          full_name: 'Sample Producer',
          role: 'PRODUCER',
          producer_profiles: {
            create: {
              business_name: 'Green Harvest Farm',
              phone: '0888123456',
              address: '10 Farm Street',
              city: 'Sandanski',
            },
          },
        },
        select: {
          id: true,
          email: true,
          full_name: true,
          role: true,
          created_at: true,
        },
      });

      expect(result).toEqual({
        message: 'Account created successfully.',
        user: createdUser,
      });

      // Sensitive password information must not be returned.
      expect(result.user).not.toHaveProperty('password_hash');
    });

    it('should register a restaurant with a restaurant profile', async () => {
      const createdUser = {
        id: restaurantUser.id,
        email: restaurantUser.email,
        full_name: restaurantUser.full_name,
        role: restaurantUser.role,
        created_at: restaurantUser.created_at,
      };

      prisma.users.create.mockResolvedValue(createdUser);

      const result = await service.register({
        ...registerDto,
        email: ' Restaurant@Example.com ',
        fullName: ' Sample Restaurant Owner ',
        role: 'RESTAURANT',
        businessName: ' Olive Restaurant ',
        phone: ' 0888654321 ',
        address: ' 20 Main Street ',
        city: ' Gotse Delchev ',
      });

      // Verify that restaurant registration creates
      // the correct role-specific profile.
      expect(prisma.users.create).toHaveBeenCalledWith({
        data: {
          email: 'restaurant@example.com',
          password_hash: 'hashed-password',
          full_name: 'Sample Restaurant Owner',
          role: 'RESTAURANT',
          restaurant_profiles: {
            create: {
              restaurant_name: 'Olive Restaurant',
              phone: '0888654321',
              address: '20 Main Street',
              city: 'Gotse Delchev',
            },
          },
        },
        select: {
          id: true,
          email: true,
          full_name: true,
          role: true,
          created_at: true,
        },
      });

      expect(result).toEqual({
        message: 'Account created successfully.',
        user: createdUser,
      });
    });

    it('should prevent public administrator registration', async () => {
      // Bypass the DTO type to test the service's own role restriction.
      const invalidDto = {
        ...registerDto,
        role: 'ADMIN',
      } as unknown as RegisterDto;

      await expect(
        service.register(invalidDto),
      ).rejects.toThrow(ForbiddenException);

      expect(prisma.users.findUnique).not.toHaveBeenCalled();
      expect(hash).not.toHaveBeenCalled();
      expect(prisma.users.create).not.toHaveBeenCalled();
    });

    it('should reject an unsupported registration role', async () => {
      const invalidDto = {
        ...registerDto,
        role: 'UNKNOWN',
      } as unknown as RegisterDto;

      await expect(
        service.register(invalidDto),
      ).rejects.toThrow(ForbiddenException);

      expect(prisma.users.create).not.toHaveBeenCalled();
    });

    it('should reject an already registered email address', async () => {
      prisma.users.findUnique.mockResolvedValue(producerUser);

      await expect(
        service.register(registerDto),
      ).rejects.toThrow(ConflictException);

      // Duplicate accounts must be rejected before hashing
      // passwords or creating database records.
      expect(hash).not.toHaveBeenCalled();
      expect(prisma.users.create).not.toHaveBeenCalled();
    });

    it('should handle a database unique constraint violation', async () => {
      // Simulate another registration creating the same email
      // after the initial duplicate email check.
      prisma.users.create.mockRejectedValue({
        code: 'P2002',
      });

      await expect(
        service.register(registerDto),
      ).rejects.toThrow(ConflictException);
    });

    it('should propagate unexpected database errors', async () => {
      const databaseError = new Error(
        'Database connection failed.',
      );

      prisma.users.create.mockRejectedValue(databaseError);

      // Unexpected errors must not be incorrectly reported
      // as duplicate email conflicts.
      await expect(
        service.register(registerDto),
      ).rejects.toBe(databaseError);
    });
  });

  // Test credential verification and token generation.
  describe('login', () => {
    it('should authenticate a user with valid credentials', async () => {
      const result = await service.login(loginDto);

      // Verify email normalization during login.
      expect(prisma.users.findUnique).toHaveBeenCalledWith({
        where: {
          email: 'producer@example.com',
        },
      });

      // Compare the submitted password with the stored hash.
      expect(compare).toHaveBeenCalledWith(
        loginDto.password,
        producerUser.password_hash,
      );

      // Generate a token containing the authenticated
      // user's identifier and role.
      expect(jwtService.signAsync).toHaveBeenCalledWith({
        sub: producerUser.id,
        role: 'PRODUCER',
      });

      expect(result).toEqual({
        message: 'Credentials verified successfully.',
        user: publicUser(producerUser),
        accessToken,
      });

      expect(result.user).not.toHaveProperty('password_hash');
    });

    it('should reject login with an unregistered email', async () => {
      prisma.users.findUnique.mockResolvedValue(null);

      await expect(
        service.login(loginDto),
      ).rejects.toThrow('Invalid email or password.');

      expect(compare).not.toHaveBeenCalled();
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });

    it('should reject login with an incorrect password', async () => {
      vi.mocked(compare).mockResolvedValue(false as never);

      await expect(
        service.login(loginDto),
      ).rejects.toThrow(UnauthorizedException);

      // Invalid credentials must never produce an access token.
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });

    it('should prevent a blocked user from logging in', async () => {
      prisma.users.findUnique.mockResolvedValue({
        ...producerUser,
        is_blocked: true,
      });

      await expect(
        service.login(loginDto),
      ).rejects.toThrow(ForbiddenException);

      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });

    it('should allow an administrator to log in', async () => {
      // Administrators cannot register publicly,
      // but existing administrator accounts can authenticate.
      prisma.users.findUnique.mockResolvedValue(adminUser);

      const result = await service.login({
        email: adminUser.email,
        password: loginDto.password,
      });

      expect(jwtService.signAsync).toHaveBeenCalledWith({
        sub: adminUser.id,
        role: 'ADMIN',
      });

      expect(result.user.role).toBe('ADMIN');
      expect(result.accessToken).toBe(accessToken);
    });
  });

  // Test access token verification and authenticated user retrieval.
  describe('getCurrentUser', () => {
    it('should return the current authenticated user', async () => {
      const result = await service.getCurrentUser(accessToken);

      expect(jwtService.verifyAsync).toHaveBeenCalledWith(
        accessToken,
      );

      // Retrieve the current account from the database
      // rather than relying only on token information.
      expect(prisma.users.findUnique).toHaveBeenCalledWith({
        where: {
          id: producerUser.id,
        },
        select: {
          id: true,
          email: true,
          full_name: true,
          role: true,
          is_blocked: true,
        },
      });

      expect(result).toEqual(publicUser(producerUser));
      expect(result).not.toHaveProperty('password_hash');
    });

    it('should reject an empty access token', async () => {
      await expect(
        service.getCurrentUser(''),
      ).rejects.toThrow(UnauthorizedException);

      expect(jwtService.verifyAsync).not.toHaveBeenCalled();
      expect(prisma.users.findUnique).not.toHaveBeenCalled();
    });

    it('should reject an invalid or expired access token', async () => {
      jwtService.verifyAsync.mockRejectedValue(
        new Error('Token expired.'),
      );

      await expect(
        service.getCurrentUser(accessToken),
      ).rejects.toThrow(
        'Invalid or expired authentication token.',
      );

      expect(prisma.users.findUnique).not.toHaveBeenCalled();
    });

    // Test malformed JWT payloads without valid user identifiers.
    it.each([
      {
        name: 'missing subject',
        payload: {},
      },
      {
        name: 'empty subject',
        payload: { sub: '' },
      },
      {
        name: 'non-string subject',
        payload: { sub: 123 },
      },
    ])(
      'should reject a token with $name',
      async ({ payload }) => {
        jwtService.verifyAsync.mockResolvedValue(payload);

        await expect(
          service.getCurrentUser(accessToken),
        ).rejects.toThrow('Invalid authentication token.');

        expect(
          prisma.users.findUnique,
        ).not.toHaveBeenCalled();
      },
    );

    it('should reject a token belonging to a deleted account', async () => {
      prisma.users.findUnique.mockResolvedValue(null);

      await expect(
        service.getCurrentUser(accessToken),
      ).rejects.toThrow('User account no longer exists.');
    });

    it('should prevent a blocked user from using an existing session', async () => {
      // A previously issued token must not bypass
      // an account restriction applied by an administrator.
      prisma.users.findUnique.mockResolvedValue({
        ...producerUser,
        is_blocked: true,
      });

      await expect(
        service.getCurrentUser(accessToken),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  // Test role-specific profile retrieval.
  describe('getProfile', () => {
    it('should return the authenticated producer profile', async () => {
      const result = await service.getProfile(accessToken);

      expect(
        prisma.producer_profiles.findUnique,
      ).toHaveBeenCalledWith({
        where: {
          user_id: producerUser.id,
        },
      });

      expect(
        prisma.restaurant_profiles.findUnique,
      ).not.toHaveBeenCalled();

      expect(result).toEqual({
        user: publicUser(producerUser),
        profile: producerProfile,
      });
    });

    it('should return the authenticated restaurant profile', async () => {
      prisma.users.findUnique.mockResolvedValue(restaurantUser);

      jwtService.verifyAsync.mockResolvedValue({
        sub: restaurantUser.id,
      });

      const result = await service.getProfile(accessToken);

      expect(
        prisma.restaurant_profiles.findUnique,
      ).toHaveBeenCalledWith({
        where: {
          user_id: restaurantUser.id,
        },
      });

      expect(
        prisma.producer_profiles.findUnique,
      ).not.toHaveBeenCalled();

      expect(result).toEqual({
        user: publicUser(restaurantUser),
        profile: restaurantProfile,
      });
    });

    it('should reject a producer without a profile', async () => {
      prisma.producer_profiles.findUnique.mockResolvedValue(null);

      await expect(
        service.getProfile(accessToken),
      ).rejects.toThrow(NotFoundException);
    });

    it('should reject a restaurant without a profile', async () => {
      prisma.users.findUnique.mockResolvedValue(restaurantUser);

      jwtService.verifyAsync.mockResolvedValue({
        sub: restaurantUser.id,
      });

      prisma.restaurant_profiles.findUnique.mockResolvedValue(null);

      await expect(
        service.getProfile(accessToken),
      ).rejects.toThrow(NotFoundException);
    });

    it('should prevent administrator access to profile management', async () => {
      prisma.users.findUnique.mockResolvedValue(adminUser);

      jwtService.verifyAsync.mockResolvedValue({
        sub: adminUser.id,
      });

      await expect(
        service.getProfile(accessToken),
      ).rejects.toThrow(ForbiddenException);

      expect(
        prisma.producer_profiles.findUnique,
      ).not.toHaveBeenCalled();

      expect(
        prisma.restaurant_profiles.findUnique,
      ).not.toHaveBeenCalled();
    });
  });

  // Test profile editing and geographical coordinate invalidation.
  describe('updateProfile', () => {
    it('should update producer account and business information', async () => {
      const updateDto: UpdateProfileDto = {
        fullName: ' Updated Producer ',
        businessName: ' Updated Farm ',
        phone: ' 0888999999 ',
        description: ' Updated farm description. ',
      };

      const updatedUser = {
        ...producerUser,
        full_name: 'Updated Producer',
      };

      const updatedProfile = {
        ...producerProfile,
        business_name: 'Updated Farm',
        phone: '0888999999',
        description: 'Updated farm description.',
      };

      // Return the original records before updating
      // and the modified records when retrieving the result.
      prisma.users.findUnique
        .mockResolvedValueOnce(producerUser)
        .mockResolvedValueOnce(updatedUser);

      prisma.producer_profiles.findUnique
        .mockResolvedValueOnce(producerProfile)
        .mockResolvedValueOnce(updatedProfile);

      const result = await service.updateProfile(
        accessToken,
        updateDto,
      );

      expect(prisma.users.update).toHaveBeenCalledWith({
        where: {
          id: producerUser.id,
        },
        data: {
          full_name: 'Updated Producer',
          updated_at: expect.any(Date),
        },
      });

      expect(
        prisma.producer_profiles.update,
      ).toHaveBeenCalledWith({
        where: {
          user_id: producerUser.id,
        },
        data: {
          phone: '0888999999',
          address: undefined,
          city: undefined,
          business_name: 'Updated Farm',
          description: 'Updated farm description.',
        },
      });

      // Account and profile updates must be grouped
      // within the same transaction.
      expect(prisma.$transaction).toHaveBeenCalledOnce();

      expect(result).toEqual({
        message: 'Profile updated successfully.',
        user: publicUser(updatedUser),
        profile: updatedProfile,
      });
    });

    it('should update restaurant business information', async () => {
      prisma.users.findUnique.mockResolvedValue(restaurantUser);

      jwtService.verifyAsync.mockResolvedValue({
        sub: restaurantUser.id,
      });

      const updateDto: UpdateProfileDto = {
        businessName: ' Updated Restaurant ',
        phone: ' 0888777777 ',
      };

      await service.updateProfile(accessToken, updateDto);

      expect(
        prisma.restaurant_profiles.update,
      ).toHaveBeenCalledWith({
        where: {
          user_id: restaurantUser.id,
        },
        data: {
          phone: '0888777777',
          address: undefined,
          city: undefined,
          restaurant_name: 'Updated Restaurant',
        },
      });

      expect(
        prisma.producer_profiles.update,
      ).not.toHaveBeenCalled();

      // The account record must not be updated
      // when the full name is omitted.
      expect(prisma.users.update).not.toHaveBeenCalled();
    });

    it('should prevent restaurants from editing farm descriptions', async () => {
      prisma.users.findUnique.mockResolvedValue(restaurantUser);

      jwtService.verifyAsync.mockResolvedValue({
        sub: restaurantUser.id,
      });

      await expect(
        service.updateProfile(accessToken, {
          description: 'Invalid restaurant description.',
        }),
      ).rejects.toThrow(BadRequestException);

      // Reject unauthorized fields before modifying any records.
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.users.update).not.toHaveBeenCalled();

      expect(
        prisma.restaurant_profiles.update,
      ).not.toHaveBeenCalled();
    });

    it('should reset producer coordinates when the address changes', async () => {
      await service.updateProfile(accessToken, {
        address: ' 25 New Farm Street ',
      });

      // Previously stored coordinates are no longer reliable
      // after the producer changes their address.
      expect(
        prisma.producer_profiles.update,
      ).toHaveBeenCalledWith({
        where: {
          user_id: producerUser.id,
        },
        data: expect.objectContaining({
          address: '25 New Farm Street',
          latitude: null,
          longitude: null,
        }),
      });
    });

    it('should reset restaurant coordinates when the city changes', async () => {
      prisma.users.findUnique.mockResolvedValue(restaurantUser);

      jwtService.verifyAsync.mockResolvedValue({
        sub: restaurantUser.id,
      });

      await service.updateProfile(accessToken, {
        city: ' Blagoevgrad ',
      });

      expect(
        prisma.restaurant_profiles.update,
      ).toHaveBeenCalledWith({
        where: {
          user_id: restaurantUser.id,
        },
        data: expect.objectContaining({
          city: 'Blagoevgrad',
          latitude: null,
          longitude: null,
        }),
      });
    });

    it('should preserve coordinates when the location remains unchanged', async () => {
      await service.updateProfile(accessToken, {
        address: ' 10 Farm Street ',
        city: ' Sandanski ',
      });

      const updateCall =
        prisma.producer_profiles.update.mock.calls[0][0];

      // Surrounding whitespace must not be interpreted
      // as an actual change of geographical location.
      expect(updateCall.data.address).toBe('10 Farm Street');
      expect(updateCall.data.city).toBe('Sandanski');

      expect(updateCall.data).not.toHaveProperty('latitude');
      expect(updateCall.data).not.toHaveProperty('longitude');
    });

    it('should allow a producer to clear the farm description', async () => {
      await service.updateProfile(accessToken, {
        description: '   ',
      });

      // An empty description is permitted by the service.
      expect(
        prisma.producer_profiles.update,
      ).toHaveBeenCalledWith({
        where: {
          user_id: producerUser.id,
        },
        data: expect.objectContaining({
          description: '',
        }),
      });
    });

    it('should prevent profile updates by a blocked user', async () => {
      prisma.users.findUnique.mockResolvedValue({
        ...producerUser,
        is_blocked: true,
      });

      await expect(
        service.updateProfile(accessToken, {
          fullName: 'Updated Name',
        }),
      ).rejects.toThrow(ForbiddenException);

      // Blocked accounts must not modify account or profile records.
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.users.update).not.toHaveBeenCalled();

      expect(
        prisma.producer_profiles.update,
      ).not.toHaveBeenCalled();

      expect(
        prisma.restaurant_profiles.update,
      ).not.toHaveBeenCalled();
    });
  });
});

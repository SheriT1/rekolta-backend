
import { Test, TestingModule } from '@nestjs/testing';
import {
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminGuard } from './admin.guard.js';
import type { AdminRequest } from './admin.guard.js';
import { AuthService } from '../auth/auth.service.js';

describe('AdminGuard', () => {
  let guard: AdminGuard;

  // Mock authentication to isolate administrator access control
  // from JWT verification and database operations.
  const authService = {
    getCurrentUser: vi.fn(),
  };

  // Sample accounts representing the three registered user roles.
  const admin = {
    id: 'admin-user-1',
    email: 'admin@example.com',
    fullName: 'Sample Administrator',
    role: 'ADMIN',
  };

  const producer = {
    id: 'producer-user-1',
    email: 'producer@example.com',
    fullName: 'Sample Producer',
    role: 'PRODUCER',
  };

  const restaurant = {
    id: 'restaurant-user-1',
    email: 'restaurant@example.com',
    fullName: 'Sample Restaurant',
    role: 'RESTAURANT',
  };

  // Create a mock HTTP execution context containing
  // the supplied request object.
  function createContext(request: Partial<AdminRequest>) {
    return {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext;
  }

  // Create a fresh authenticated request for each test
  // because the guard modifies the request object.
  function createAuthenticatedRequest(): Partial<AdminRequest> {
    return {
      cookies: {
        rekolta_access_token: 'test-token',
      },
    };
  }

  beforeEach(async () => {
    // Reset mock implementations and call history
    // to ensure independent test execution.
    vi.resetAllMocks();

    // Initialize the guard with the mocked authentication service.
    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          AdminGuard,
          {
            provide: AuthService,
            useValue: authService,
          },
        ],
      }).compile();

    guard = module.get<AdminGuard>(AdminGuard);
  });

  // Verify that the guard is initialized successfully.
  it('should be defined', () => {
    expect(guard).toBeDefined();
  });

  // Test successful administrator authentication.
  describe('administrator access', () => {
    it('should grant access to an authenticated administrator', async () => {
      authService.getCurrentUser.mockResolvedValue(admin);

      const request = createAuthenticatedRequest();
      const context = createContext(request);

      const result = await guard.canActivate(context);

      // Authenticate using the access token extracted
      // from the request cookie.
      expect(
        authService.getCurrentUser,
      ).toHaveBeenCalledWith('test-token');

      expect(result).toBe(true);

      // Attach the authenticated administrator identifier
      // for use by administrative controller operations.
      expect(request.adminUser).toEqual({
        id: admin.id,
      });
    });
  });

  // Test authentication requirements.
  describe('authentication', () => {
    const invalidRequests: {
      name: string;
      request: Partial<AdminRequest>;
    }[] = [
      {
        name: 'missing cookies',
        request: {},
      },
      {
        name: 'missing access token',
        request: {
          cookies: {},
        },
      },
      {
        name: 'empty access token',
        request: {
          cookies: {
            rekolta_access_token: '',
          },
        },
      },
      {
        name: 'non-string access token',
        request: {
          cookies: {
            rekolta_access_token: 123,
          },
        },
      },
    ];

    it.each(invalidRequests)(
      'should reject requests with $name',
      async ({ request }) => {
        const context = createContext(request);

        await expect(
          guard.canActivate(context),
        ).rejects.toThrow(UnauthorizedException);

        // Missing or malformed tokens must be rejected
        // before reaching the authentication service.
        expect(
          authService.getCurrentUser,
        ).not.toHaveBeenCalled();

        expect(request.adminUser).toBeUndefined();
      },
    );

    it('should reject an invalid or expired access token', async () => {
      // Simulate token verification failure.
      authService.getCurrentUser.mockRejectedValue(
        new UnauthorizedException(
          'Invalid or expired authentication token.',
        ),
      );

      const request = createAuthenticatedRequest();
      const context = createContext(request);

      await expect(
        guard.canActivate(context),
      ).rejects.toThrow(UnauthorizedException);

      expect(
        authService.getCurrentUser,
      ).toHaveBeenCalledWith('test-token');

      // Failed authentication must not attach
      // an administrator identity to the request.
      expect(request.adminUser).toBeUndefined();
    });

    it('should reject a blocked administrator account', async () => {
      // Simulate the authentication service rejecting
      // a blocked account.
      authService.getCurrentUser.mockRejectedValue(
        new ForbiddenException(
          'Your account has been blocked.',
        ),
      );

      const request = createAuthenticatedRequest();
      const context = createContext(request);

      await expect(
        guard.canActivate(context),
      ).rejects.toThrow(ForbiddenException);

      expect(request.adminUser).toBeUndefined();
    });
  });

  // Test role-based restrictions for administrative functionality.
  describe('role restrictions', () => {
    it.each([producer, restaurant])(
      'should prevent $role accounts from accessing administrative endpoints',
      async (user) => {
        authService.getCurrentUser.mockResolvedValue(user);

        const request = createAuthenticatedRequest();
        const context = createContext(request);

        await expect(
          guard.canActivate(context),
        ).rejects.toThrow(
          'Administrator access is required.',
        );

        // Authentication alone is insufficient.
        // The authenticated account must have the ADMIN role.
        expect(
          authService.getCurrentUser,
        ).toHaveBeenCalledWith('test-token');

        expect(request.adminUser).toBeUndefined();
      },
    );
  });
});

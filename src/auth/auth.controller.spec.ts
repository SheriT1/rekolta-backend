
import { Test, TestingModule } from '@nestjs/testing';
import {
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { Request, Response } from 'express';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import type { RegisterDto } from './dto/register.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { UpdateProfileDto } from './dto/update-profile.dto.js';

describe('AuthController', () => {
  let controller: AuthController;

  // Mock authentication service methods to isolate
  // controller behaviour from authentication business logic.
  const authService = {
    register: vi.fn(),
    login: vi.fn(),
    getCurrentUser: vi.fn(),
    getProfile: vi.fn(),
    updateProfile: vi.fn(),
  };

  // Mock Express response methods used to manage cookies.
  const response = {
    cookie: vi.fn(),
    clearCookie: vi.fn(),
  };

  const mockResponse = response as unknown as Response;

  // Sample authenticated producer account.
  const user = {
    id: 'producer-user-1',
    email: 'producer@example.com',
    fullName: 'Sample Producer',
    role: 'PRODUCER',
  };

  // Sample producer profile returned by the authentication service.
  const profile = {
    id: 'producer-1',
    user_id: user.id,
    business_name: 'Green Harvest Farm',
    phone: '0888123456',
    address: '10 Farm Street',
    city: 'Sandanski',
    description: 'A local family-owned farm.',
  };

  const accessToken = 'test-access-token';

  // Simulate a request containing an authentication cookie.
  const authenticatedRequest = {
    cookies: {
      rekolta_access_token: accessToken,
    },
} as unknown as Request;

  // Sample registration input.
  const registerDto: RegisterDto = {
    email: 'producer@example.com',
    password: 'TestPassword123!',
    fullName: 'Sample Producer',
    role: 'PRODUCER',
    businessName: 'Green Harvest Farm',
    phone: '0888123456',
    address: '10 Farm Street',
    city: 'Sandanski',
  };

  // Sample login credentials.
  const loginDto: LoginDto = {
    email: 'producer@example.com',
    password: 'TestPassword123!',
  };

  // Sample profile update input.
  const updateDto: UpdateProfileDto = {
    fullName: 'Updated Producer',
    businessName: 'Updated Farm',
  };

  // Sample successful authentication result.
  const loginResult = {
    message: 'Credentials verified successfully.',
    user,
    accessToken,
  };

  beforeEach(async () => {
    // Reset mock implementations and call history
    // to ensure independent test execution.
    vi.resetAllMocks();

    // Use a predictable non-production environment by default.
    vi.stubEnv('NODE_ENV', 'test');

    // Initialize the controller with a mocked authentication service.
    const module: TestingModule =
      await Test.createTestingModule({
        controllers: [AuthController],
        providers: [
          {
            provide: AuthService,
            useValue: authService,
          },
        ],
      }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  afterEach(() => {
    // Restore environment variables after each test.
    vi.unstubAllEnvs();
  });

  // Verify that the controller is initialized successfully.
  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  // Test registration requests and service error propagation.
  describe('register', () => {
    it('should forward registration data to the authentication service', async () => {
      const registrationResult = {
        message: 'Account created successfully.',
        user: {
          id: user.id,
          email: user.email,
          full_name: user.fullName,
          role: user.role,
          created_at: new Date('2026-11-01'),
        },
      };

      authService.register.mockResolvedValue(
        registrationResult,
      );

      const result = await controller.register(registerDto);

      // Registration validation and account creation
      // are handled by the authentication service.
      expect(authService.register).toHaveBeenCalledWith(
        registerDto,
      );

      expect(result).toEqual(registrationResult);
    });

    it('should propagate a duplicate email registration error', async () => {
      authService.register.mockRejectedValue(
        new ConflictException('Email is already registered.'),
      );

      await expect(
        controller.register(registerDto),
      ).rejects.toThrow(ConflictException);
    });
  });

  // Test login and authentication cookie creation.
  describe('login', () => {
    beforeEach(() => {
      authService.login.mockResolvedValue(loginResult);
    });

    it('should authenticate a user and create an authentication cookie', async () => {
      const result = await controller.login(
        loginDto,
        mockResponse,
      );

      expect(authService.login).toHaveBeenCalledWith(
        loginDto,
      );

      // Verify the authentication cookie configuration.
      // HttpOnly prevents client-side JavaScript from reading it.
      // SameSite Lax provides protection against certain
      // cross-site request forgery scenarios.
      expect(response.cookie).toHaveBeenCalledWith(
        'rekolta_access_token',
        accessToken,
        {
          httpOnly: true,
          secure: false,
          sameSite: 'lax',
          maxAge: 60 * 60 * 1000,
          path: '/',
        },
      );

      // Return user information without exposing the access token
      // in the response body.
      expect(result).toEqual({
        message: loginResult.message,
        user,
      });

      expect(result).not.toHaveProperty('accessToken');
    });

    it('should create a secure authentication cookie in production', async () => {
      // Production cookies must be restricted to secure connections.
      vi.stubEnv('NODE_ENV', 'production');

      await controller.login(loginDto, mockResponse);

      expect(response.cookie).toHaveBeenCalledWith(
        'rekolta_access_token',
        accessToken,
        {
          httpOnly: true,
          secure: true,
          sameSite: 'lax',
          maxAge: 60 * 60 * 1000,
          path: '/',
        },
      );
    });

    it('should reject invalid login credentials without creating a cookie', async () => {
      authService.login.mockRejectedValue(
        new UnauthorizedException(
          'Invalid email or password.',
        ),
      );

      await expect(
        controller.login(loginDto, mockResponse),
      ).rejects.toThrow(UnauthorizedException);

      // Failed authentication must not create a session cookie.
      expect(response.cookie).not.toHaveBeenCalled();
    });

    it('should prevent blocked users from receiving an authentication cookie', async () => {
      authService.login.mockRejectedValue(
        new ForbiddenException(
          'Your account has been blocked.',
        ),
      );

      await expect(
        controller.login(loginDto, mockResponse),
      ).rejects.toThrow(ForbiddenException);

      expect(response.cookie).not.toHaveBeenCalled();
    });
  });

  // Test retrieval of the currently authenticated user.
  describe('getMe', () => {
    it('should return the current authenticated user', async () => {
      authService.getCurrentUser.mockResolvedValue(user);

      const result = await controller.getMe(
        authenticatedRequest,
      );

      // Extract the access token from the request cookie
      // and forward it to the authentication service.
      expect(
        authService.getCurrentUser,
      ).toHaveBeenCalledWith(accessToken);

      expect(result).toEqual({
        user,
      });
    });
  });

  // Test authenticated profile retrieval.
  describe('getProfile', () => {
    it('should return the authenticated user profile', async () => {
      const profileResult = {
        user,
        profile,
      };

      authService.getProfile.mockResolvedValue(
        profileResult,
      );

      const result = await controller.getProfile(
        authenticatedRequest,
      );

      expect(authService.getProfile).toHaveBeenCalledWith(
        accessToken,
      );

      expect(result).toEqual(profileResult);
    });
  });

  // Test authenticated profile editing.
  describe('updateProfile', () => {
    it('should forward the access token and profile update data', async () => {
      const updateResult = {
        message: 'Profile updated successfully.',
        user: {
          ...user,
          fullName: 'Updated Producer',
        },
        profile: {
          ...profile,
          business_name: 'Updated Farm',
        },
      };

      authService.updateProfile.mockResolvedValue(
        updateResult,
      );

      const result = await controller.updateProfile(
        authenticatedRequest,
        updateDto,
      );

      // Profile ownership is determined through the access token
      // rather than an identifier supplied in the request body.
      expect(
        authService.updateProfile,
      ).toHaveBeenCalledWith(
        accessToken,
        updateDto,
      );

      expect(result).toEqual(updateResult);
    });
  });

  // Define protected controller operations for reusable
  // authentication tests.
  const protectedEndpoints = [
    {
      name: 'getMe',
      invoke: (request: Request) =>
        controller.getMe(request),
      mock: authService.getCurrentUser,
    },
    {
      name: 'getProfile',
      invoke: (request: Request) =>
        controller.getProfile(request),
      mock: authService.getProfile,
    },
    {
      name: 'updateProfile',
      invoke: (request: Request) =>
        controller.updateProfile(request, updateDto),
      mock: authService.updateProfile,
    },
  ];

  // Test authentication requirements for protected operations.
  describe('authentication', () => {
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

    // Combine each protected endpoint with every invalid
    // cookie scenario to verify consistent authentication behaviour.
    const authenticationCases = protectedEndpoints.flatMap(
      (endpoint) =>
        invalidRequests.map((invalidRequest) => ({
          endpoint: endpoint.name,
          scenario: invalidRequest.name,
          invoke: endpoint.invoke,
          mock: endpoint.mock,
          request: invalidRequest.request,
        })),
    );

    it.each(authenticationCases)(
      'should reject $endpoint with $scenario',
      async ({ invoke, mock, request }) => {
        await expect(
          invoke(request),
        ).rejects.toThrow(UnauthorizedException);

        // Missing or malformed tokens must be rejected
        // before reaching the authentication service.
        expect(mock).not.toHaveBeenCalled();
      },
    );

    it.each(protectedEndpoints)(
      'should reject an invalid access token for $name',
      async ({ invoke, mock }) => {
        // Simulate token verification failure in the service.
        mock.mockRejectedValue(
          new UnauthorizedException(
            'Invalid or expired authentication token.',
          ),
        );

        await expect(
          invoke(authenticatedRequest),
        ).rejects.toThrow(UnauthorizedException);

        expect(mock).toHaveBeenCalledOnce();
      },
    );
  });

  // Test logout and authentication cookie removal.
  describe('logout', () => {
    it('should clear the authentication cookie', () => {
      const result = controller.logout(mockResponse);

      // Cookie removal must use the corresponding
      // cookie name, path and security configuration.
      expect(response.clearCookie).toHaveBeenCalledWith(
        'rekolta_access_token',
        {
          httpOnly: true,
          secure: false,
          sameSite: 'lax',
          path: '/',
        },
      );

      expect(result).toEqual({
        message: 'Logged out successfully.',
      });
    });

    it('should clear the secure authentication cookie in production', () => {
      vi.stubEnv('NODE_ENV', 'production');

      controller.logout(mockResponse);

      expect(response.clearCookie).toHaveBeenCalledWith(
        'rekolta_access_token',
        {
          httpOnly: true,
          secure: true,
          sameSite: 'lax',
          path: '/',
        },
      );
    });
  });
});

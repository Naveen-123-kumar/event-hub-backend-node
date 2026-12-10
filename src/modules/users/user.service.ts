import bcrypt from "bcrypt";
import { Types } from "mongoose";
import { AccessTokenPayload } from "../../utils/jwt";
import {
  EmailVerificationToken,
  Otp,
  PasswordResetToken,
  RefreshToken,
  User,
} from "../auth/auth.model";
import { AccountStatus, UserRole } from "../auth/auth.types";
import { Organization } from "../organizations/organization.model";

import {
  CreateOrganizationAdminInput,
  GetUsersQuery,
  UpdateUserInput,
  UpdateUserRoleInput,
  UpdateUserStatusInput,
} from "./user.types";

export const createOrganizationAdmin = async (
  data: CreateOrganizationAdminInput,
  currentUser: AccessTokenPayload,
) => {
  if (!Types.ObjectId.isValid(data.organizationId)) {
    throw new Error("Invalid organization ID");
  }

  const organization = await Organization.findOne({
    _id: new Types.ObjectId(data.organizationId),
  });

  if (
    currentUser.role !== UserRole.SUPER_ADMIN &&
    (!currentUser.organizationId ||
      currentUser.organizationId !== data.organizationId)
  ) {
    throw new Error("Access denied for this organization");
  }

  if (!organization) {
    throw new Error("Organization not found");
  }

  if (organization.status !== "active") {
    throw new Error("Cannot create admin for an inactive organization");
  }

  const existingUser = await User.findOne({
    email: data.email.toLowerCase(),
  });

  if (existingUser) {
    throw new Error("User with this email already exists");
  }

  const hashedPassword = await bcrypt.hash(data.password, 12);

  const user = await User.create({
    email: data.email.toLowerCase(),
    password: hashedPassword,
    isEmailVerified: true,
    authProvider: "local",
    role: UserRole.ORGANIZATION_ADMIN,
    organizationId: new Types.ObjectId(data.organizationId),
  });

  return {
    id: user._id,
    email: user.email,
    role: user.role,
    organizationId: user.organizationId,
    isEmailVerified: user.isEmailVerified,
    createdAt: user.createdAt,
  };
};

export const getUsers = async (
  query: GetUsersQuery,
  currentUser: AccessTokenPayload,
) => {
  const { page, limit, search, role, organizationId } = query;

  const filter: Record<string, unknown> = {};

  if (currentUser.role === UserRole.SUPER_ADMIN) {
    if (organizationId) {
      filter.organizationId = new Types.ObjectId(organizationId);
    }
  } else {
    if (!currentUser.organizationId) {
      throw new Error("User is not associated with an organization");
    }

    if (organizationId && organizationId !== currentUser.organizationId) {
      throw new Error("Access denied for this organization");
    }

    filter.organizationId = new Types.ObjectId(currentUser.organizationId);
  }

  if (role) {
    filter.role = role;
  }

  if (search) {
    filter.$or = [
      {
        email: {
          $regex: search,
          $options: "i",
        },
      },
    ];
  }

  const skip = (page - 1) * limit;

  const [users, total] = await Promise.all([
    User.find(filter)
      .select("-password -providerId")
      .populate("organizationId", "name slug status")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),

    User.countDocuments(filter),
  ]);

  return {
    users,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const getUserById = async (
  userId: string,
  currentUser: AccessTokenPayload,
) => {
  if (!Types.ObjectId.isValid(userId)) {
    throw new Error("Invalid user ID");
  }

  const filter: Record<string, unknown> = {
    _id: new Types.ObjectId(userId),
  };

  if (currentUser.role !== UserRole.SUPER_ADMIN) {
    if (!currentUser.organizationId) {
      throw new Error("User is not associated with an organization");
    }

    filter.organizationId = new Types.ObjectId(currentUser.organizationId);
  }

  const user = await User.findOne(filter)
    .select("-password -providerId")
    .populate("organizationId", "name slug status");

  if (!user) {
    throw new Error("User not found");
  }

  return user;
};

export const updateUser = async (
  userId: string,
  data: UpdateUserInput,
  currentUser: AccessTokenPayload,
) => {
  if (!Types.ObjectId.isValid(userId)) {
    throw new Error("Invalid user ID");
  }

  if (currentUser.role !== UserRole.SUPER_ADMIN) {
    if (!currentUser.organizationId) {
      throw new Error("User is not associated with an organization");
    }
    const target = await User.findOne({
      _id: new Types.ObjectId(userId),
      organizationId: new Types.ObjectId(currentUser.organizationId),
    }).select("_id");
    if (!target) throw new Error("Access denied for this organization");
  }

  if (data.email) {
    const existingUser = await User.findOne({
      email: data.email.toLowerCase(),
      _id: {
        $ne: new Types.ObjectId(userId),
      },
    });

    if (existingUser) {
      throw new Error("User with this email already exists");
    }

    data.email = data.email.toLowerCase();
  }

  if (data.organizationId) {
    if (!Types.ObjectId.isValid(data.organizationId)) {
      throw new Error("Invalid organization ID");
    }

    if (data.organizationId === null) {
      const target = await User.findById(userId).select("role");
      if (target?.role === UserRole.SUPPORT_AGENT) {
        throw new Error("Support agents must remain assigned to an organization");
      }
    }
    if (
      currentUser.role !== UserRole.SUPER_ADMIN &&
      data.organizationId !== currentUser.organizationId
    ) {
      throw new Error("Access denied for this organization");
    }

    const organization = await Organization.findById(data.organizationId);

    if (!organization) {
      throw new Error("Organization not found");
    }

    if (organization.status !== "active") {
      throw new Error("Cannot assign user to an inactive organization");
    }
  }

  const user = await User.findByIdAndUpdate(
    userId,
    {
      $set: data,
    },
    {
      new: true,
      runValidators: true,
    },
  )
    .select("-password -providerId")
    .populate("organizationId", "name slug status");

  if (!user) {
    throw new Error("User not found");
  }

  return user;
};

export const updateUserRole = async (
  userId: string,
  data: UpdateUserRoleInput,
  currentUser: AccessTokenPayload,
) => {
  if (!Types.ObjectId.isValid(userId)) {
    throw new Error("Invalid user ID");
  }

  if (data.role === UserRole.SUPER_ADMIN) {
    throw new Error("Super Admin role cannot be assigned through this API");
  }

  if (currentUser.role !== UserRole.SUPER_ADMIN) {
    if (!currentUser.organizationId) {
      throw new Error("User is not associated with an organization");
    }
    if (data.role === UserRole.ORGANIZATION_ADMIN) {
      throw new Error("Organization Admin role cannot be assigned by this role");
    }
    const target = await User.findOne({
      _id: new Types.ObjectId(userId),
      organizationId: new Types.ObjectId(currentUser.organizationId),
    }).select("_id");
    if (!target) throw new Error("Access denied for this organization");
  }

  const targetUser = await User.findById(userId).select("role organizationId");
  if (!targetUser) throw new Error("User not found");
  if (targetUser.role === UserRole.SUPER_ADMIN) {
    throw new Error("Super Admin accounts cannot be changed through this endpoint");
  }
  if (data.role === UserRole.SUPPORT_AGENT && !targetUser.organizationId) {
    throw new Error("Support agents must be assigned to an organization");
  }

  const user = await User.findByIdAndUpdate(
    userId,
    {
      $set: {
        role: data.role,
      },
    },
    {
      new: true,
      runValidators: true,
    },
  )
    .select("-password -providerId")
    .populate("organizationId", "name slug status");

  if (!user) {
    throw new Error("User not found");
  }

  return user;
};

export const updateUserStatus = async (
  userId: string,
  data: UpdateUserStatusInput,
  currentUser: AccessTokenPayload,
) => {
  if (!Types.ObjectId.isValid(userId)) {
    throw new Error("Invalid user ID");
  }

  if (currentUser.role !== UserRole.SUPER_ADMIN) {
    throw new Error("Only a Super Admin can change account status");
  }

  const target = await User.findById(userId).select("role accountStatus");
  if (!target) throw new Error("User not found");
  if (target.role === UserRole.SUPER_ADMIN && data.accountStatus === AccountStatus.BLOCKED) {
    throw new Error("Super Admin accounts cannot be blocked through this endpoint");
  }

  const changes: Record<string, unknown> = {};
  if (data.isEmailVerified !== undefined) changes.isEmailVerified = data.isEmailVerified;
  if (data.accountStatus !== undefined) {
    changes.accountStatus = data.accountStatus;
    changes.blockedReason = data.accountStatus === AccountStatus.BLOCKED ? data.reason : undefined;
    changes.blockedAt = data.accountStatus === AccountStatus.BLOCKED ? new Date() : null;
  }

  const user = await User.findByIdAndUpdate(
    userId,
    {
      $set: changes,
      $unset: data.accountStatus === AccountStatus.ACTIVE ? { blockedReason: 1 } : {},
    },
    {
      new: true,
      runValidators: true,
    },
  )
    .select("-password -providerId")
    .populate("organizationId", "name slug status");

  if (!user) {
    throw new Error("User not found");
  }

  if (data.accountStatus === AccountStatus.BLOCKED) {
    await Promise.all([
      RefreshToken.updateMany({ userId: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } }),
      Otp.deleteMany({ userId: user._id }),
    ]);
  }

  return user;
};

export const deleteUser = async (
  userId: string,
  currentUser?: AccessTokenPayload,
) => {
  if (!Types.ObjectId.isValid(userId)) {
    throw new Error("Invalid user ID");
  }

  if (currentUser && currentUser.role !== UserRole.SUPER_ADMIN) {
    if (!currentUser.organizationId) {
      throw new Error("User is not associated with an organization");
    }
  }

  const filter: Record<string, unknown> = { _id: new Types.ObjectId(userId) };
  if (currentUser && currentUser.role !== UserRole.SUPER_ADMIN) {
    filter.organizationId = new Types.ObjectId(currentUser.organizationId!);
  }
  const user = await User.findOne(filter);

  if (!user) {
    throw new Error("User not found");
  }

  if (user.role === UserRole.SUPER_ADMIN) {
    const superAdmins = await User.countDocuments({ role: UserRole.SUPER_ADMIN });
    if (superAdmins <= 1) {
      throw new Error("Cannot delete the last super admin");
    }
  }

  await Promise.all([
    RefreshToken.deleteMany({ userId: user._id }),
    Otp.deleteMany({ userId: user._id }),
    PasswordResetToken.deleteMany({ userId: user._id }),
    EmailVerificationToken.deleteMany({ userId: user._id }),
  ]);

  await User.findByIdAndDelete(user._id);

  return { id: user._id.toString(), email: user.email };
};

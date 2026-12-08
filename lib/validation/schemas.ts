import { z } from "zod";

export const strongPasswordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters long")
  .max(128, "Password must be 128 characters or fewer")
  .refine(
    (v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /[0-9]/.test(v),
    "Password must include uppercase, lowercase, and at least one number",
  );

export const loginSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address"),
  password: z.string().min(1, "Please enter your password"),
  rememberMe: z.boolean(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address"),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Please enter your current password"),
    newPassword: strongPasswordSchema,
    confirmPassword: z.string().min(1, "Please confirm your new password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: "New password must be different from your current password",
    path: ["newPassword"],
  });

export const resetRecoveryPasswordSchema = z
  .object({
    newPassword: strongPasswordSchema,
    confirmPassword: z.string().min(1, "Please confirm your new password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const createClientSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters")
      .max(120, "Full name must be 120 characters or fewer"),
    email: z.string().trim().email("Please enter a valid email address"),
    phone: z.string().trim().max(30, "Phone number is too long").optional().or(z.literal("")),
    joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Valid start date is required"),
    cycleEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Valid end date is required"),
    batchId: z.string().optional().or(z.literal("")),
    customTiming: z
      .string()
      .trim()
      .max(80, "Session timing must be 80 characters or fewer")
      .optional()
      .or(z.literal("")),
    monthlyFee: z
      .string()
      .trim()
      .optional()
      .or(z.literal(""))
      .refine((v) => !v || (!Number.isNaN(Number(v)) && Number(v) >= 0), "Fee must be 0 or more"),
    temporaryPassword: strongPasswordSchema,
    notes: z.string().max(2000, "Notes must be 2000 characters or fewer").optional().or(z.literal("")),
    isActive: z.boolean(),
  })
  .refine((d) => d.cycleEndDate >= d.joiningDate, {
    message: "End date must be on or after start date",
    path: ["cycleEndDate"],
  })
  .refine((d) => d.batchId !== "__custom__" || (d.customTiming ?? "").trim().length >= 2, {
    message: "Please write a session timing (at least 2 characters)",
    path: ["customTiming"],
  });

export const editClientSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters")
      .max(120, "Full name must be 120 characters or fewer"),
    email: z.string().trim().email("Please enter a valid email address"),
    phone: z.string().trim().max(30, "Phone number is too long").optional().or(z.literal("")),
    joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Valid start date is required"),
    cycleEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Valid end date is required"),
    batchId: z.string().optional().or(z.literal("")),
    customTiming: z
      .string()
      .trim()
      .max(80, "Session timing must be 80 characters or fewer")
      .optional()
      .or(z.literal("")),
    monthlyFee: z
      .string()
      .trim()
      .optional()
      .or(z.literal(""))
      .refine((v) => !v || (!Number.isNaN(Number(v)) && Number(v) >= 0), "Fee must be 0 or more"),
    notes: z.string().max(2000, "Notes must be 2000 characters or fewer").optional().or(z.literal("")),
    isActive: z.boolean(),
  })
  .refine((d) => d.cycleEndDate >= d.joiningDate, {
    message: "End date must be on or after start date",
    path: ["cycleEndDate"],
  })
  .refine((d) => d.batchId !== "__custom__" || (d.customTiming ?? "").trim().length >= 2, {
    message: "Please write a session timing (at least 2 characters)",
    path: ["customTiming"],
  });

export const batchSchema = z
  .object({
    name: z.string().trim().min(2, "Batch name must be at least 2 characters").max(80),
    description: z.string().trim().max(400).optional().or(z.literal("")),
    startTime: z.string().optional().or(z.literal("")),
    endTime: z.string().optional().or(z.literal("")),
    isActive: z.boolean(),
  })
  .refine(
    (data) => {
      if (data.startTime && data.endTime) {
        return data.endTime > data.startTime;
      }
      return true;
    },
    {
      message: "End time must be after start time",
      path: ["endTime"],
    },
  );

export const sessionSchema = z
  .object({
    sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Valid session date is required"),
    sessionName: z
      .string()
      .trim()
      .min(2, "Session name must be at least 2 characters")
      .max(100),
    batchId: z.string().optional().or(z.literal("")),
    startTime: z.string().optional().or(z.literal("")),
    endTime: z.string().optional().or(z.literal("")),
  })
  .refine(
    (data) => {
      if (data.startTime && data.endTime) {
        return data.endTime > data.startTime;
      }
      return true;
    },
    {
      message: "End time must be after start time",
      path: ["endTime"],
    },
  );

export const studioSettingsSchema = z.object({
  studioName: z.string().trim().min(2, "Studio name is required").max(120),
  contactNumber: z.string().trim().max(30).optional().or(z.literal("")),
  address: z.string().trim().max(300).optional().or(z.literal("")),
  timezone: z.string().trim().min(2, "Timezone is required"),
  defaultSessionName: z.string().trim().min(2, "Default session name is required").max(100),
  defaultSessionTime: z.string().optional().or(z.literal("")),
  themePreference: z.enum(["sage", "forest", "ivory"]),
});

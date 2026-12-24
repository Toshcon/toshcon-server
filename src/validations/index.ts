import { z } from "zod";

export const uuidSchema = z.uuid();

export { envSchema } from "./env.schema.js";
export type { Env } from "./env.schema.js";
export { organisationRejectionSchema, organisationInvitationSchema, mailMessageSchema } from "./organisation-workflow.schema.js";
export { approvalIdSchema, userApprovalSchema, organisationApprovalSchema, gstStorageKeySchema, gstCertificateSchema } from "./approval.schema.js";
export { uploadKindSchema, uploadRequestSchema, storageKeySchema, getUploadType } from "./upload.schema.js";
export type { UploadKind } from "./upload.schema.js";
export { productIdSchema, productCreateSchema, productDetailsSchema, productImagesSchema, productDocumentsSchema } from "./product.schema.js";
export type { ProductCreateInput, ProductDetailsInput, ProductFilesInput } from "./product.schema.js";
export { productSeoSchema, type ProductSeoInput } from "./product.schema.js";
export { productCategoryCreateSchema, productTypeCreateSchema, productTypeOrderSchema } from "./product-classification.schema.js";
export type { ProductCategoryCreateInput, ProductTypeCreateInput, ProductTypeOrderInput } from "./product-classification.schema.js";
export { signUpSchema, confirmSignUpSchema, resendCodeSchema, onboardingSchema, organisationInputSchema } from "./auth.schema.js";
export type { SignUpInput, OnboardingInput } from "./auth.schema.js";
export { loginSchema, challengeSchema, refreshSessionSchema, resetPasswordSchema } from "./auth.schema.js";
export type { LoginInput } from "./auth.schema.js";
export * from "./catalog.schema.js";
export * from "./enquiry.schema.js";
export * from "./career.schema.js";
export * from "./job-application.schema.js";
export * from "./event.schema.js";
export * from "./page-seo.schema.js";

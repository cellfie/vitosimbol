import type {
  CreateCategoryInput,
  CreateProductInput,
  UpdateCategoryInput,
  UpdateProductInput,
} from "@cabana/shared";
import { apiGet, apiPatch, apiPost } from "./api";

export type BrandDto = {
  id: string;
  code: string;
  name: string;
  tagline: string | null;
  isActive: boolean;
};

export type UnitDto = {
  id: string;
  code: string;
  name: string;
  symbol: string;
  allowsDecimal: boolean;
  isActive: boolean;
};

export type CategoryDto = {
  id: string;
  brandId: string;
  parentId: string | null;
  name: string;
  slug: string;
  isActive: boolean;
  sortOrder?: number;
  productCount?: number;
  brand: { id: string; code: string; name: string };
  parent: { id: string; name: string } | null;
};

export type ProductPriceHistoryDto = {
  id: string;
  costPrice: number;
  salePrice: number;
  reason: string | null;
  changedBy: string | null;
  createdAt: string;
};

export type ProductDto = {
  id: string;
  brandId: string;
  brand: { id: string; code: string; name: string };
  categoryId: string | null;
  category: { id: string; name: string; parentId: string | null } | null;
  baseUnitId: string;
  baseUnit: { id: string; code: string; name: string; symbol: string };
  name: string;
  description: string | null;
  sku: string | null;
  barcode: string | null;
  salePrice: number;
  unitSalePrice: number | null;
  costPrice?: number;
  marginPercent?: number | null;
  minStock: number;
  dualMode: boolean;
  unitWeight: number | null;
  trackExpiry: boolean;
  isActive: boolean;
  imageUrl?: string | null;
  createdAt?: string;
  updatedAt?: string;
  priceHistory?: ProductPriceHistoryDto[];
};

export type ProductsListMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export function getBrands() {
  return apiGet<{ data: BrandDto[] }>("/brands");
}

export function getUnits() {
  return apiGet<{ data: UnitDto[] }>("/units");
}

export function getCategories(brandId?: string) {
  const qs = brandId ? `?brandId=${brandId}` : "";
  return apiGet<{ data: CategoryDto[] }>(`/categories${qs}`);
}

export function createCategory(input: CreateCategoryInput) {
  return apiPost<{ data: CategoryDto }>("/categories", input);
}

export function updateCategory(id: string, input: UpdateCategoryInput) {
  return apiPatch<{ data: CategoryDto }>(`/categories/${id}`, input);
}

export function getProducts(params?: {
  brandId?: string;
  categoryId?: string;
  q?: string;
  includeInactive?: boolean;
  status?: "active" | "inactive" | "all";
  page?: number;
  limit?: number;
  sortBy?: "name" | "salePrice" | "brand";
  sortDir?: "asc" | "desc";
  minSalePrice?: number;
  maxSalePrice?: number;
}) {
  const search = new URLSearchParams();
  if (params?.brandId) search.set("brandId", params.brandId);
  if (params?.categoryId) search.set("categoryId", params.categoryId);
  if (params?.q) search.set("q", params.q);
  if (params?.includeInactive) search.set("includeInactive", "true");
  if (params?.status) search.set("status", params.status);
  if (params?.page != null) search.set("page", String(params.page));
  if (params?.limit != null) search.set("limit", String(params.limit));
  if (params?.sortBy) search.set("sortBy", params.sortBy);
  if (params?.sortDir) search.set("sortDir", params.sortDir);
  if (params?.minSalePrice != null) search.set("minSalePrice", String(params.minSalePrice));
  if (params?.maxSalePrice != null) search.set("maxSalePrice", String(params.maxSalePrice));
  const qs = search.toString();
  return apiGet<{ data: ProductDto[]; meta: ProductsListMeta }>(
    `/products${qs ? `?${qs}` : ""}`,
  );
}

export function getProductById(id: string) {
  return apiGet<{ data: ProductDto }>(`/products/${id}`);
}

export function createProduct(input: CreateProductInput) {
  return apiPost<{ data: ProductDto }>("/products", input);
}

export function updateProduct(id: string, input: UpdateProductInput) {
  return apiPatch<{ data: ProductDto }>(`/products/${id}`, input);
}

export function getProductByBarcode(code: string) {
  return apiGet<{ data: ProductDto }>(`/products/by-barcode/${encodeURIComponent(code)}`);
}

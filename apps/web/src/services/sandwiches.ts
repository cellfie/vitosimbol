import type {
  CreateSandwichRecipeInput,
  SandwichCostPreviewInput,
  UpdateSandwichRecipeInput,
} from "@cabana/shared";
import { apiDelete, apiGet, apiPatch, apiPost } from "./api";

export type SandwichRecipeItemDto = {
  id?: string;
  ingredientId: string;
  quantity: number;
  sortOrder: number;
  layerLabel: string;
  isOptional: boolean;
  unitSalePrice?: number;
  lineSaleSubtotal?: number;
  unitCost?: number;
  lineCost?: number;
  ingredient: {
    id: string;
    name: string;
    baseUnit: { id: string; code: string; symbol: string; name: string };
    salePrice?: number;
    stockAvailable: number;
  };
};

export type SandwichRecipeDto = {
  id: string;
  productId: string;
  name: string;
  description: string | null;
  targetMarginPercent?: number;
  extraCost?: number;
  suggestedPrice?: number;
  finalPrice: number;
  isActive: boolean;
  ingredientSaleTotal?: number;
  ingredientCost?: number;
  totalCost?: number;
  grossMarginPercent?: number | null;
  markupPercent?: number | null;
  product: {
    id: string;
    name: string;
    brandId: string;
    brand: { id: string; code: string; name: string };
    baseUnit: { id: string; code: string; symbol: string; name: string };
    salePrice: number;
  };
  items: SandwichRecipeItemDto[];
  createdAt: string;
  updatedAt: string;
};

export type SandwichCostPreviewDto = {
  lines: Array<{
    ingredientId: string;
    ingredientName: string;
    quantity: number;
    unitSymbol: string;
    stockAvailable: number;
    unitSalePrice?: number;
    lineSaleSubtotal?: number;
    unitCost?: number;
    lineCost?: number;
  }>;
  ingredientSaleTotal?: number;
  ingredientCost?: number;
  extraCost?: number;
  totalCost?: number;
  targetMarginPercent?: number;
  suggestedPrice: number;
  finalPrice: number;
  grossMarginPercent?: number | null;
  markupPercent?: number | null;
};

export type SandwichRecipesListMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export function getSandwichRecipes(params?: {
  q?: string;
  includeInactive?: boolean;
  status?: "active" | "inactive" | "all";
  page?: number;
  limit?: number;
  sortBy?: "name" | "finalPrice";
  sortDir?: "asc" | "desc";
}) {
  const qs = new URLSearchParams();
  if (params?.q) qs.set("q", params.q);
  if (params?.includeInactive) qs.set("includeInactive", "true");
  if (params?.status) qs.set("status", params.status);
  if (params?.page != null) qs.set("page", String(params.page));
  if (params?.limit != null) qs.set("limit", String(params.limit));
  if (params?.sortBy) qs.set("sortBy", params.sortBy);
  if (params?.sortDir) qs.set("sortDir", params.sortDir);
  const suffix = qs.toString() ? `?${qs}` : "";
  return apiGet<{ data: SandwichRecipeDto[]; meta: SandwichRecipesListMeta }>(
    `/sandwiches/recipes${suffix}`,
  );
}

export function getSandwichRecipe(id: string) {
  return apiGet<{ data: SandwichRecipeDto }>(`/sandwiches/recipes/${id}`);
}

export function createSandwichRecipe(input: CreateSandwichRecipeInput) {
  return apiPost<{ data: SandwichRecipeDto }>("/sandwiches/recipes", input);
}

export function updateSandwichRecipe(id: string, input: UpdateSandwichRecipeInput) {
  return apiPatch<{ data: SandwichRecipeDto }>(`/sandwiches/recipes/${id}`, input);
}

export function recalculateSandwichRecipe(id: string) {
  return apiPost<{ data: SandwichRecipeDto }>(`/sandwiches/recipes/${id}/recalculate`);
}

export function previewSandwichCost(input: SandwichCostPreviewInput) {
  return apiPost<{ data: SandwichCostPreviewDto }>("/sandwiches/cost-preview", input);
}

export function deleteSandwichRecipe(id: string) {
  return apiDelete<{
    data: {
      action: "deleted" | "deactivated";
      recipe: SandwichRecipeDto | null;
    };
  }>(`/sandwiches/recipes/${id}`);
}

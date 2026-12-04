import type { HealthResponse, ReadyResponse } from "@cabana/shared";
import { apiGet } from "./api";

export function getHealth() {
  return apiGet<HealthResponse>("/health");
}

export function getReady() {
  return apiGet<ReadyResponse>("/ready");
}

export type BrandDto = {
  id: string;
  code: string;
  name: string;
  tagline: string | null;
  isActive: boolean;
};

export function getBrands() {
  return apiGet<{ data: BrandDto[] }>("/brands");
}

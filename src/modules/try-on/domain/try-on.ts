import type { Product, Size } from '../../catalog/domain/product';

export interface AvatarProfile {
  id: string;
  height: number;
  chest: number;
  waist: number;
  hips: number;
  avatarFile: string;
  measurementFile: string;
  verified: boolean;
}
export interface Measurements {
  height: number;
  chest: number;
  waist: number;
}
export interface Colorway {
  id: string;
  label: string;
  index: number;
}
export interface SourceVariant {
  size: Size;
  project: string;
  grading?: { group: string; size: string };
  material: string;
  colors: Colorway[];
}
export interface ImportPackage {
  version: 1;
  product: Product;
  variants: SourceVariant[];
}
export interface FittingJob {
  id: string;
  fingerprint: string;
  productId: string;
  slug: string;
  profile: AvatarProfile;
  variant: SourceVariant;
  directory: string;
  createdAt: string;
}
export type JobStatus = 'queued' | 'running' | 'failed' | 'complete';
export interface QueuedJob {
  job: FittingJob;
  status: JobStatus;
  attempts: number;
  error: string | null;
  lease: string | null;
}
export interface ReadyPreview {
  profile: Omit<AvatarProfile, 'avatarFile' | 'measurementFile' | 'verified'>;
  angles: { angle: number; url: string }[];
  revision: string;
}
export interface TryOnResponse {
  status: 'ready' | 'preparing' | 'unavailable';
  selectedProfile: ReadyPreview['profile'] | null;
  profiles: ReadyPreview['profile'][];
  colors: { id: string; label: string }[];
  selectedColor: string | null;
  angles: ReadyPreview['angles'];
}

export function nearestProfile<T extends Measurements & { id: string }>(
  profiles: T[],
  measurements: Measurements,
): T | undefined {
  return [...profiles].sort(
    (a, b) =>
      Math.abs(a.height - measurements.height) - Math.abs(b.height - measurements.height) ||
      distance(a, measurements) - distance(b, measurements) ||
      a.id.localeCompare(b.id),
  )[0];
}
function distance(a: Measurements, b: Measurements) {
  return (a.chest - b.chest) ** 2 + (a.waist - b.waist) ** 2;
}
export function publicProfile(profile: AvatarProfile): ReadyPreview['profile'] {
  return {
    id: profile.id,
    height: profile.height,
    chest: profile.chest,
    waist: profile.waist,
    hips: profile.hips,
  };
}

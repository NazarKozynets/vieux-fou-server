export interface OrderIdentity {
  fingerprint(canonicalInput: string): string;
  nextId(): string;
}

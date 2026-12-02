export interface TestDatabase {
  url: string;
  close(): Promise<void>;
}
export function testPostgres(): Promise<TestDatabase>;
export function testDatabase(): Promise<TestDatabase>;

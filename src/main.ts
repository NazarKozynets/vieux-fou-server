import { createApplication } from './bootstrap';

async function main() {
  const { app, config } = await createApplication();
  await app.listen(config.port, config.host);
  console.log(`Vieux Fou API: http://${config.host}:${config.port}/api/health`);
}
void main().catch(() => {
  console.error('API startup failed. Check environment and database connectivity.');
  process.exitCode = 1;
});

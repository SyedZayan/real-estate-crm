// Never load a developer's live database for the legacy memory suite.
process.env.NODE_ENV = 'test';
process.env.DATA_MODE = 'memory';
process.env.JWT_SECRET = 'test-run-only-isolated-memory-secret';

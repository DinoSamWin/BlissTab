export type FirebaseApp = {
  name: string;
  options: Record<string, unknown>;
};

const extensionApps: FirebaseApp[] = [];

export function initializeApp(
  options: Record<string, unknown> = {},
  name = '[DEFAULT]'
): FirebaseApp {
  const existing = extensionApps.find((candidate) => candidate.name === name);
  if (existing) return existing;

  const app = { name, options };
  extensionApps.push(app);
  return app;
}

export function getApps(): FirebaseApp[] {
  return [...extensionApps];
}

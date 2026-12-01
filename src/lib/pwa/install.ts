/** Small, testable rules for the installable app (no browser APIs here). */
export function shouldRegisterServiceWorker(nodeEnv: string | undefined, supported: boolean, secure: boolean): boolean {
  return nodeEnv === "production" && supported && secure;
}

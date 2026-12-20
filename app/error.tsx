"use client";

export default function ErrorScreen({ reset }: { reset: () => void }) {
  return <main className="error-screen"><h1>Command Center unavailable</h1><button className="button primary" onClick={reset}>Retry</button></main>;
}

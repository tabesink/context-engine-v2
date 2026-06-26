"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { APIError } from "@/lib/api/client";
import { useAuthStore } from "@/stores/auth-store";

function errorMessage(error: unknown) {
  if (error instanceof TypeError && error.message === "Failed to fetch") {
    return "Cannot reach the API. Wait for the backend to finish starting, then try again.";
  }
  if (error instanceof APIError) {
    const body = error.body as { detail?: unknown } | null;
    if (typeof body?.detail === "string") return body.detail;
  }
  if (error instanceof Error && error.message) return error.message;
  return "Login failed";
}

export default function LoginPage() {
  const router = useRouter();
  const login = useAuthStore((state) => state.login);
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(username.trim(), password);
      router.replace("/chat");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-white px-6 py-10">
      <Card className="w-full max-w-sm rounded-lg border-neutral-200 bg-white py-0 shadow-none">
        <CardHeader className="px-6 pb-0 pt-6 text-center">
          <div className="mx-auto grid size-16 place-items-center rounded-lg bg-neutral-50">
            <Image src="/logo.svg" alt="Knowledge Graph" width={48} height={48} priority className="size-12" />
          </div>
          <div className="mt-4">
            <h1 className="text-xl font-semibold tracking-tight text-neutral-950">Sign in</h1>
            <p className="mt-1 text-sm text-neutral-600">Use your local team account to access chat.</p>
          </div>
        </CardHeader>

        <CardContent className="px-6 pb-6 pt-6">
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="username" className="text-sm font-medium text-neutral-950">
                Username
              </Label>
              <Input
                id="username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                className="rounded-md border-neutral-200 bg-white shadow-none"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password" className="text-sm font-medium text-neutral-950">
                Password
              </Label>
              <Input
                id="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                type="password"
                autoComplete="current-password"
                className="rounded-md border-neutral-200 bg-white shadow-none"
                required
              />
            </div>

            {error ? (
              <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
            ) : null}

            <Button type="submit" disabled={busy} className="w-full rounded-md shadow-none">
              {busy ? "Signing in..." : "Sign in"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}

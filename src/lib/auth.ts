import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "./supabase/server";

const ownerContext = new AsyncLocalStorage<string>();

export const getCurrentUser = cache(async () => {
  const scopedOwner = ownerContext.getStore();
  if (scopedOwner) return { id: scopedOwner };
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  return user;
});

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function currentOwnerId(): Promise<string> {
  const scopedOwner = ownerContext.getStore();
  if (scopedOwner) return scopedOwner;
  const user = await getCurrentUser();
  if (!user) throw new Error("Authentication required");
  return user.id;
}

export function runAsOwner<T>(ownerId: string, task: () => T): T {
  return ownerContext.run(ownerId, task);
}

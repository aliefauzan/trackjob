import { describe, expect, it } from "vitest";
import { localAutoLoginCredentials } from "./local-auto-login";

const env = {
  NODE_ENV: "development",
  TRACKJOB_LOCAL_AUTO_LOGIN: "true",
  TRACKJOB_DEV_LOGIN_EMAIL: "me@trackjob.localhost",
  TRACKJOB_DEV_LOGIN_PASSWORD: "pw",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:55621",
};
const local = { host: "127.0.0.1:3000", forwardedHost: null };

describe("localAutoLoginCredentials", () => {
  it("signs in on a local host against a local Supabase", () => {
    expect(localAutoLoginCredentials(env, local)).toEqual({ email: "me@trackjob.localhost", password: "pw" });
    expect(localAutoLoginCredentials(env, { host: "localhost:3000", forwardedHost: "localhost:3000" })).not.toBeNull();
  });

  it("stays off unless the flag and credentials are set", () => {
    expect(localAutoLoginCredentials({ ...env, TRACKJOB_LOCAL_AUTO_LOGIN: undefined }, local)).toBeNull();
    expect(localAutoLoginCredentials({ ...env, TRACKJOB_DEV_LOGIN_PASSWORD: "" }, local)).toBeNull();
  });

  it("stays off in a production build (next start listens on all interfaces)", () => {
    expect(localAutoLoginCredentials({ ...env, NODE_ENV: "production" }, local)).toBeNull();
  });

  it("stays off for a hosted Supabase", () => {
    expect(localAutoLoginCredentials({ ...env, NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co" }, local)).toBeNull();
  });

  it("stays off for a non-local or tunnelled host", () => {
    expect(localAutoLoginCredentials(env, { host: "trackjob.example.com", forwardedHost: null })).toBeNull();
    expect(localAutoLoginCredentials(env, { host: "localhost:3000", forwardedHost: "abc.ngrok.app" })).toBeNull();
    expect(localAutoLoginCredentials(env, { host: null, forwardedHost: null })).toBeNull();
  });
});

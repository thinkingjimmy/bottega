/**
 * [INPUT]: SharingAccount context and host linking capability.
 * [OUTPUT]: Finalized Option B3 signed-out Connect stage with Apple, Google, and inline email OTP, and the trial line under them while the relay bills.
 * [POS]: Stage 1 of the desktop and web Connect settings page; renders zero settings.
 * [PROTOCOL]: Update this header when making changes.
 */

import { T, useGT } from "gt-react";
import { MailIcon } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";

import { type EmailSignInFlow, useSharingAccount } from "~/bottega/access/AccessAccount";
import { resolveCloudPublicConfig } from "~/cloud/publicConfig";
import { retryClerkLoad } from "~/components/clerk/clerkLoadFailure";
import { Button } from "~/components/ui/button";
import { ConnectSignInPlanLine } from "./ConnectSignInPlanLine";
import { ConnectSkyWash } from "./ConnectSkyWash";

function AppleIcon() {
  return (
    <svg className="size-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg className="size-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z" />
    </svg>
  );
}

function HeroDeviceDiagram() {
  return (
    <div aria-hidden="true" className="mb-7 flex items-center">
      <div className="flex size-11 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground">
        <svg
          className="size-[18px]"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        >
          <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
          <path d="M11 18h2" />
        </svg>
      </div>
      <svg className="h-3.5 w-[46px] text-success-foreground" viewBox="0 0 46 14">
        <line x1="4" y1="7" x2="40" y2="7" stroke="currentColor" strokeWidth="1.5" />
        <path
          d="M36 3.5 42 7l-6 3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="flex size-[58px] items-center justify-center rounded-xl bg-foreground text-background shadow-md">
        <svg
          className="size-6"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        >
          <rect x="3" y="5" width="18" height="11" rx="2" />
          <path d="M2 19h20" />
        </svg>
      </div>
      <svg className="h-3.5 w-[46px] text-success-foreground" viewBox="0 0 46 14">
        <line x1="6" y1="7" x2="40" y2="7" stroke="currentColor" strokeWidth="1.5" />
        <path
          d="M10 3.5 4 7l6 3.5M36 3.5 42 7l-6 3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="flex size-11 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground">
        <svg
          className="size-[18px]"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        >
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <path d="M8 20h8M12 16v4" />
        </svg>
      </div>
    </div>
  );
}

function UnavailableSignInNotice() {
  const config = resolveCloudPublicConfig();
  const hasCloudConfig = Boolean(
    config.clerkPublishableKey && config.clerkJwtTemplate && config.relayUrl,
  );
  const inPlainBrowser = typeof window !== "undefined" && window.desktopBridge === undefined;
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3.5 text-sm text-muted-foreground">
      {hasCloudConfig && inPlainBrowser ? (
        <T>Open the Bottega desktop app to sign in and connect your devices.</T>
      ) : (
        <T>Account sign-in is not configured in this build.</T>
      )}
    </div>
  );
}

export function ConnectSignedOutView({ linkHost }: { readonly linkHost: boolean }) {
  const gt = useGT();
  const account = useSharingAccount();
  const [email, setEmail] = useState("");
  const [otpStep, setOtpStep] = useState<{
    readonly flow: EmailSignInFlow;
    readonly email: string;
  } | null>(null);
  const [code, setCode] = useState("");
  const [inlineError, setInlineError] = useState<string | null>(null);
  const otpInputRef = useRef<HTMLInputElement | null>(null);

  const errorMessage = inlineError ?? account.error;

  const handleSendCode = async (event: FormEvent) => {
    event.preventDefault();
    if (account.busy) return;
    setInlineError(null);
    const trimmed = email.trim();
    const result = await account.startEmailSignIn(trimmed, linkHost);
    if (!result.ok) {
      setInlineError(result.error);
      return;
    }
    setCode("");
    setOtpStep({ flow: result.flow, email: trimmed });
    queueMicrotask(() => otpInputRef.current?.focus());
  };

  const handleVerifyCode = async (event: FormEvent) => {
    event.preventDefault();
    if (!otpStep || account.busy) return;
    setInlineError(null);
    const result = await account.verifyEmailSignIn(otpStep.flow, code);
    if (!result.ok) {
      setInlineError(result.error);
    }
  };

  return (
    <div
      id="connect-account"
      className="relative flex min-h-[calc(100vh-8rem)] flex-col items-center justify-center overflow-hidden rounded-xl px-6 py-11"
    >
      <ConnectSkyWash />

      <div className="relative z-10 flex w-full max-w-[470px] flex-col items-center text-center">
        <HeroDeviceDiagram />

        <h1 className="text-3xl font-semibold leading-tight tracking-tight text-foreground">
          <T>Use this computer from anywhere</T>
        </h1>
        <p className="mt-3 max-w-[490px] text-balance text-base leading-relaxed text-foreground/75">
          <T>
            Watch agent progress and get notified on your phone. Pick up projects and terminals from
            another computer over any network.
          </T>
        </p>

        <div className="mt-8 flex w-full max-w-[344px] flex-col gap-2.5">
          {account.signInStatus === "loading" ? (
            <p role="status" className="py-4 text-sm text-muted-foreground">
              {gt`Checking your account…`}
            </p>
          ) : account.signInStatus === "failed" ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card p-4">
              <p role="alert" className="text-sm text-muted-foreground">
                {gt`Account sign-in did not load. Check your network and try again.`}
              </p>
              <Button size="sm" onClick={retryClerkLoad}>
                <T>Try again</T>
              </Button>
            </div>
          ) : account.signInStatus === "unavailable" ? (
            <UnavailableSignInNotice />
          ) : (
            <>
              <button
                type="button"
                disabled={account.busy}
                onClick={() => {
                  setInlineError(null);
                  void account.signInWith("oauth_apple", linkHost);
                }}
                className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-foreground text-sm font-medium text-background transition-opacity hover:opacity-90 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <AppleIcon />
                <span>{gt`Continue with Apple`}</span>
              </button>

              <button
                type="button"
                disabled={account.busy}
                onClick={() => {
                  setInlineError(null);
                  void account.signInWith("oauth_google", linkHost);
                }}
                className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-card text-sm font-medium text-foreground transition-colors hover:bg-muted/60 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <GoogleIcon />
                <span>{gt`Continue with Google`}</span>
              </button>

              <div className="my-1 flex items-center gap-2.5">
                <div className="h-px flex-1 bg-border/70" />
                <span className="text-2xs text-muted-foreground">{gt`or sign in with email`}</span>
                <div className="h-px flex-1 bg-border/70" />
              </div>

              {otpStep === null ? (
                <form
                  onSubmit={(event) => void handleSendCode(event)}
                  className="flex h-11 items-center gap-2 rounded-lg border border-input bg-card py-1 pr-1 pl-3 focus-within:border-foreground"
                >
                  <MailIcon
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                  <input
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.currentTarget.value)}
                    placeholder={gt`Enter your email address`}
                    aria-label={gt`Email address`}
                    disabled={account.busy}
                    className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
                  />
                  <button
                    type="submit"
                    disabled={account.busy || email.trim().length === 0}
                    className="h-[34px] shrink-0 cursor-pointer rounded-md bg-muted px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/80 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {gt`Continue`}
                  </button>
                </form>
              ) : (
                <form
                  onSubmit={(event) => void handleVerifyCode(event)}
                  className="flex flex-col gap-2.5 rounded-lg border border-foreground/45 bg-card p-3 text-left"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="truncate">
                      {gt`Enter the 6-digit code sent to ${{ email: otpStep.email }}`}
                    </span>
                    <button
                      type="button"
                      disabled={account.busy}
                      onClick={() => {
                        setOtpStep(null);
                        setCode("");
                        setInlineError(null);
                      }}
                      className="shrink-0 cursor-pointer text-2xs text-muted-foreground underline hover:text-foreground disabled:cursor-not-allowed"
                    >
                      {gt`Change`}
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input
                      ref={otpInputRef}
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={8}
                      value={code}
                      onChange={(event) => setCode(event.currentTarget.value)}
                      placeholder="000 000"
                      aria-label={gt`6-digit verification code`}
                      disabled={account.busy}
                      className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-center text-sm font-semibold tracking-widest text-foreground outline-none focus:border-foreground"
                    />
                    <button
                      type="submit"
                      disabled={account.busy || code.replace(/\D/gu, "").length < 6}
                      className="h-9 shrink-0 cursor-pointer rounded-md bg-foreground px-3.5 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {gt`Sign in`}
                    </button>
                  </div>
                </form>
              )}

              {errorMessage ? (
                <p role="alert" className="text-xs text-destructive">
                  {errorMessage}
                </p>
              ) : null}

              <ConnectSignInPlanLine />

              <p className="mt-2 text-xs text-muted-foreground">
                <T>New to Bottega? An account is created automatically.</T>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

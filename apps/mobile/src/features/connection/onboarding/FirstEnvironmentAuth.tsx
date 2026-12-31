/**
 * [INPUT]: Clerk Expo headless auth hooks (useSSO, useSignIn, useSignUp) and onboarding UI primitives.
 * [OUTPUT]: FirstEnvironmentAuth, with email codes, iOS password sign-in, social sign-in and privacy information.
 * [POS]: Replaces Clerk's third-party AuthView inside first-environment onboarding.
 * [PROTOCOL]: Update this header when making changes.
 */

import { isClerkAPIResponseError, useSignIn as usePasswordSignIn, useSSO } from "@clerk/expo";
import { useSignIn, useSignUp } from "@clerk/expo/legacy";
import * as AuthSession from "expo-auth-session";
import Constants from "expo-constants";
import * as WebBrowser from "expo-web-browser";
import { useGT, useLocale } from "gt-react-native";
import { useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, type TextInputInstance, View } from "react-native";

import { AppText as Text, AppTextInput } from "../../../components/ui/AppText";
import { privacyPolicyUrl } from "../../settings/lib/legal-document-url";
import { cn } from "../../../lib/cn";
import {
  isLikelyEmailAddress,
  normalizeOtpCode,
  OTP_CODE_LENGTH,
  resolveEmailSignInFactor,
  resolveOAuthProviderOrder,
  resolveOAuthRedirectUri,
} from "./FirstEnvironmentLayout.logic";
import {
  AppleProviderMark,
  GoogleProviderMark,
  OnboardingButton,
} from "./FirstEnvironmentPrimitives";
import { FirstEnvironmentScreen, SetupNotice } from "./FirstEnvironmentScreen";

WebBrowser.maybeCompleteAuthSession();

type SocialStrategy = "oauth_apple" | "oauth_google";
type CodeFlow = "sign-in" | "sign-up";
type EmailStep = { stage: "otp"; flow: CodeFlow } | { stage: "password" };
type StartSsoFlow = ReturnType<typeof useSSO>["startSSOFlow"];
type LegacySignIn = NonNullable<ReturnType<typeof useSignIn>["signIn"]>;
type LegacySetActive = NonNullable<ReturnType<typeof useSignIn>["setActive"]>;
type LegacySignUp = NonNullable<ReturnType<typeof useSignUp>["signUp"]>;

const OTP_SLOTS = [0, 1, 2, 3, 4, 5] as const;

function hasClerkError(error: unknown, ...codes: readonly string[]): boolean {
  return isClerkAPIResponseError(error) && error.errors.some(({ code }) => codes.includes(code));
}

function readClerkErrorMessage(error: unknown, fallback: string): string {
  if (isClerkAPIResponseError(error)) {
    const first = error.errors[0];
    const detail = first?.longMessage ?? first?.message;
    if (detail) return detail;
  }
  return fallback;
}

async function runOAuthAttempt(
  startSSOFlow: StartSsoFlow,
  strategy: SocialStrategy,
  messages: { readonly incomplete: string; readonly failed: string },
): Promise<string | null> {
  try {
    const nativeRedirect = resolveOAuthRedirectUri(Constants.expoConfig?.scheme);
    const redirectUrl = AuthSession.makeRedirectUri({
      path: "sso-callback",
      ...(nativeRedirect ? { native: nativeRedirect } : {}),
    });
    const result = await startSSOFlow({ strategy, redirectUrl });
    if (result.createdSessionId && result.setActive) {
      await result.setActive({ session: result.createdSessionId });
      return null;
    }
    const sessionType: string | undefined = result.authSessionResult?.type;
    if (sessionType === "cancel" || sessionType === "dismiss") return null;
    return messages.incomplete;
  } catch (caught) {
    return readClerkErrorMessage(caught, messages.failed);
  }
}

async function startEmailAttempt(
  signIn: LegacySignIn,
  signUp: LegacySignUp,
  targetEmail: string,
  messages: { readonly socialOnly: string; readonly sendFailed: string },
): Promise<
  { readonly ok: true; readonly step: EmailStep } | { readonly ok: false; readonly error: string }
> {
  try {
    const attempt = await signIn.create({ identifier: targetEmail });
    const factor = resolveEmailSignInFactor(Platform.OS, attempt.supportedFirstFactors);
    if (!factor) return { ok: false, error: messages.socialOnly };
    if (factor.strategy === "password") return { ok: true, step: { stage: "password" } };
    await signIn.prepareFirstFactor(factor);
    return { ok: true, step: { stage: "otp", flow: "sign-in" } };
  } catch (caught) {
    if (hasClerkError(caught, "form_identifier_not_found", "identifier_already_signed_in")) {
      try {
        await signUp.create({ emailAddress: targetEmail });
        await signUp.prepareEmailAddressVerification({ strategy: "email_code" });
        return { ok: true, step: { stage: "otp", flow: "sign-up" } };
      } catch (signUpError) {
        return { ok: false, error: readClerkErrorMessage(signUpError, messages.sendFailed) };
      }
    }
    return { ok: false, error: readClerkErrorMessage(caught, messages.sendFailed) };
  }
}

async function verifyEmailCodeAttempt(
  signIn: LegacySignIn,
  signUp: LegacySignUp,
  setActive: LegacySetActive,
  flowKind: CodeFlow,
  code: string,
  messages: { readonly incomplete: string; readonly invalid: string },
): Promise<string | null> {
  try {
    const result =
      flowKind === "sign-in"
        ? await signIn.attemptFirstFactor({ strategy: "email_code", code })
        : await signUp.attemptEmailAddressVerification({ code });
    if (result.status === "complete" && result.createdSessionId) {
      await setActive({ session: result.createdSessionId });
      return null;
    }
    return messages.incomplete;
  } catch (caught) {
    return readClerkErrorMessage(caught, messages.invalid);
  }
}

function PasswordStep({ email, onBack }: { readonly email: string; readonly onBack: () => void }) {
  const gt = useGT();
  const { signIn, fetchStatus } = usePasswordSignIn();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const busy = fetchStatus === "fetching";

  const submit = async () => {
    if (busy || !password) return;
    setError(null);
    const failed = gt`Could not sign in. Try again.`;
    try {
      const result = await signIn.password({ emailAddress: email, password });
      if (result.error) {
        if (hasClerkError(result.error, "form_password_incorrect")) {
          setPassword("");
          setError(gt`Incorrect password. Try again.`);
        } else {
          setError(failed);
        }
        return;
      }
      if (signIn.status !== "complete") {
        setError(failed);
        return;
      }
      const activated = await signIn.finalize();
      if (activated.error) setError(failed);
    } catch {
      setError(failed);
    }
  };

  return (
    <FirstEnvironmentScreen
      onBack={onBack}
      busy={busy}
      title={gt`Enter your password`}
      detail={email}
      footer={
        <OnboardingButton
          fullWidth
          tone="primary"
          label={gt`Sign in`}
          trailingIcon="arrow.right"
          loading={busy}
          disabled={busy || !password}
          onPress={() => void submit()}
        />
      }
    >
      <View className="gap-3">
        <AppTextInput
          accessibilityLabel={gt`Password`}
          placeholder={gt`Password`}
          secureTextEntry
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="password"
          returnKeyType="go"
          editable={!busy}
          value={password}
          onChangeText={(value) => {
            setPassword(value);
            setError(null);
          }}
          onSubmitEditing={() => void submit()}
          className="rounded-[12px] bg-card"
        />
        {error ? <SetupNotice kind="error" title={error} /> : null}
      </View>
    </FirstEnvironmentScreen>
  );
}

export function FirstEnvironmentAuth(props: { readonly onBack?: (() => void) | undefined }) {
  const gt = useGT();
  const policy = privacyPolicyUrl(useLocale());
  const { startSSOFlow } = useSSO();
  const { isLoaded: signInLoaded, signIn, setActive } = useSignIn();
  const { isLoaded: signUpLoaded, signUp } = useSignUp();

  const [step, setStep] = useState<EmailStep | null>(null);
  const [email, setEmail] = useState("");
  const [emailFocused, setEmailFocused] = useState(false);
  const [code, setCode] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const emailInputRef = useRef<TextInputInstance>(null);
  const otpInputRef = useRef<TextInputInstance>(null);

  const ready = signInLoaded && signUpLoaded;
  const busy = busyAction !== null;

  const handleBack = () => {
    if (busy) return;
    if (step) {
      setStep(null);
      setCode("");
      setError(null);
      setNotice(null);
      return;
    }
    props.onBack?.();
  };

  const handleOAuth = async (strategy: SocialStrategy) => {
    if (!ready || busy) return;
    setBusyAction(strategy);
    setError(null);
    setNotice(null);
    const nextError = await runOAuthAttempt(startSSOFlow, strategy, {
      incomplete: gt`Sign-in was not completed. Try again or continue with email.`,
      failed: gt`Could not sign in. Try again.`,
    });
    if (nextError) setError(nextError);
    setBusyAction(null);
  };

  const prepareEmail = async (targetEmail: string, isResend: boolean) => {
    if (!signIn || !signUp) return;
    setBusyAction(isResend ? "resend" : "email");
    setError(null);
    setNotice(null);
    const outcome = await startEmailAttempt(signIn, signUp, targetEmail, {
      socialOnly: gt`This account uses Apple or Google sign-in. Choose a provider above.`,
      sendFailed: gt`Could not send verification code.`,
    });
    if (outcome.ok) {
      setStep(outcome.step);
      if (isResend && outcome.step.stage === "otp") setNotice(gt`Sent a new verification code.`);
    } else {
      setError(outcome.error);
    }
    setBusyAction(null);
  };

  const handleEmail = () => {
    if (!ready || busy) return;
    const trimmed = email.trim();
    if (!isLikelyEmailAddress(trimmed)) {
      setError(gt`Enter a valid email address.`);
      return;
    }
    setEmail(trimmed);
    setCode("");
    void prepareEmail(trimmed, false);
  };

  const handleVerifyCode = async (submittedCode = code) => {
    if (!ready || busy || !signIn || !signUp || !setActive || step?.stage !== "otp") return;
    const normalized = normalizeOtpCode(submittedCode);
    if (normalized.length < OTP_CODE_LENGTH) {
      setError(gt`Enter the 6-digit verification code.`);
      return;
    }
    setBusyAction("verify");
    setError(null);
    setNotice(null);
    const nextError = await verifyEmailCodeAttempt(
      signIn,
      signUp,
      setActive,
      step.flow,
      normalized,
      {
        incomplete: gt`Verification could not be completed. Try again or use Apple or Google.`,
        invalid: gt`Invalid or expired code. Try again.`,
      },
    );
    if (nextError) setError(nextError);
    setBusyAction(null);
  };

  if (step?.stage === "password") {
    return <PasswordStep email={email} onBack={handleBack} />;
  }

  if (step?.stage === "otp") {
    const normalizedCode = normalizeOtpCode(code);
    const activeIndex = Math.min(normalizedCode.length, OTP_CODE_LENGTH - 1);

    return (
      <FirstEnvironmentScreen
        onBack={handleBack}
        busy={busy}
        title={gt`Enter verification code`}
        detail={gt`We sent a 6-digit code to ${{ email }}.`}
        footer={
          <OnboardingButton
            fullWidth
            tone="primary"
            label={gt`Verify & sign in`}
            trailingIcon="arrow.right"
            loading={busyAction === "verify"}
            disabled={busy || normalizedCode.length < OTP_CODE_LENGTH}
            onPress={() => void handleVerifyCode()}
          />
        }
      >
        <View className="gap-3">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt`Verification code`}
            onPress={() => otpInputRef.current?.focus()}
            className="relative"
          >
            <View className="flex-row justify-between gap-2">
              {OTP_SLOTS.map((slot) => {
                const digit = normalizedCode[slot] ?? "";
                const focused = slot === activeIndex && !busy;
                return (
                  <View
                    key={slot}
                    className={cn(
                      "h-12 flex-1 items-center justify-center rounded-[12px] border bg-card",
                      focused ? "border-foreground" : "border-input-border",
                    )}
                  >
                    <Text className="font-mono text-xl font-t3-semibold text-foreground">
                      {digit}
                    </Text>
                  </View>
                );
              })}
            </View>
            <AppTextInput
              ref={otpInputRef}
              accessibilityLabel={gt`6-digit verification code`}
              autoFocus
              editable={!busy}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              maxLength={OTP_CODE_LENGTH}
              value={normalizedCode}
              onChangeText={(value) => {
                const next = normalizeOtpCode(value);
                setCode(next);
                setError(null);
                if (next.length === OTP_CODE_LENGTH) {
                  void handleVerifyCode(next);
                }
              }}
              style={styles.hiddenOtpInput}
            />
          </Pressable>

          <View className="flex-row items-center gap-2">
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => void prepareEmail(email, true)}
              className="py-1 active:opacity-70"
            >
              <Text className="text-xs font-t3-medium text-foreground-muted">
                {gt`Resend code`}
              </Text>
            </Pressable>
            <Text className="text-xs text-foreground-muted/50">·</Text>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={handleBack}
              className="py-1 active:opacity-70"
            >
              <Text className="text-xs font-t3-medium text-foreground-muted">
                {gt`Change email`}
              </Text>
            </Pressable>
          </View>

          {notice ? <SetupNotice title={notice} icon="checkmark.circle" /> : null}
          {error ? <SetupNotice kind="error" title={error} /> : null}
        </View>
      </FirstEnvironmentScreen>
    );
  }

  return (
    <FirstEnvironmentScreen
      welcome={!props.onBack}
      onBack={props.onBack ? handleBack : undefined}
      busy={busy}
      title={gt`Use your computer from your phone`}
      detail={gt`Sign in with the same Bottega account as your computer to discover and connect your computers automatically.`}
    >
      <View className="gap-3.5">
        <View className="gap-2.5">
          {resolveOAuthProviderOrder(Platform.OS).map((strategy) =>
            strategy === "oauth_apple" ? (
              <OnboardingButton
                key={strategy}
                fullWidth
                tone="outline"
                leading={<AppleProviderMark />}
                label={gt`Continue with Apple`}
                loading={busyAction === "oauth_apple"}
                disabled={!ready || busy}
                onPress={() => void handleOAuth("oauth_apple")}
              />
            ) : (
              <OnboardingButton
                key={strategy}
                fullWidth
                tone="outline"
                leading={<GoogleProviderMark />}
                label={gt`Continue with Google`}
                loading={busyAction === "oauth_google"}
                disabled={!ready || busy}
                onPress={() => void handleOAuth("oauth_google")}
              />
            ),
          )}
        </View>

        <View className="flex-row items-center gap-3 py-0.5">
          <View className="h-px flex-1 bg-border" />
          <Text className="text-xs text-foreground-muted">{gt`or email`}</Text>
          <View className="h-px flex-1 bg-border" />
        </View>

        <Pressable
          accessible={false}
          onPress={() => emailInputRef.current?.focus()}
          className={cn(
            "overflow-hidden rounded-[12px] border bg-card px-3.5 py-2.5",
            emailFocused ? "border-foreground" : "border-border",
          )}
        >
          <Text className="text-3xs font-t3-semibold text-foreground-muted">
            {gt`Email address`}
          </Text>
          <AppTextInput
            ref={emailInputRef}
            accessibilityLabel={gt`Email address`}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType={Platform.OS === "ios" ? "next" : "send"}
            editable={ready && !busy}
            placeholder={gt`you@example.com`}
            value={email}
            onFocus={() => setEmailFocused(true)}
            onBlur={() => setEmailFocused(false)}
            onSubmitEditing={handleEmail}
            onChangeText={(value) => {
              setEmail(value);
              setError(null);
            }}
            className="min-h-[28px] rounded-none border-0 bg-transparent px-0 py-0.5 text-[15px]"
          />
        </Pressable>

        <OnboardingButton
          fullWidth
          tone="primary"
          label={Platform.OS === "ios" ? gt`Continue` : gt`Send code`}
          trailingIcon="arrow.right"
          loading={busyAction === "email"}
          disabled={!ready || busy}
          onPress={handleEmail}
        />

        {Platform.OS === "ios" ? (
          <View className="items-center gap-1 px-2">
            <Text className="text-center text-xs leading-relaxed text-foreground-muted">
              {gt`An account is created automatically on first sign-in.`}
            </Text>
            <Pressable
              accessibilityRole="link"
              hitSlop={8}
              onPress={() => void WebBrowser.openBrowserAsync(policy)}
            >
              <Text className="text-xs font-t3-medium text-foreground-muted underline">{gt`Privacy Policy`}</Text>
            </Pressable>
          </View>
        ) : (
          <Text className="px-2 pt-0.5 text-center text-xs leading-relaxed text-foreground-muted">
            {gt`An account is created automatically on first sign-in.`}
          </Text>
        )}

        {error ? <SetupNotice kind="error" title={error} /> : null}
      </View>
    </FirstEnvironmentScreen>
  );
}

const styles = StyleSheet.create({
  hiddenOtpInput: {
    position: "absolute",
    inset: 0,
    opacity: 0.01,
    minHeight: 48,
    borderWidth: 0,
    backgroundColor: "transparent",
    color: "transparent",
  },
});

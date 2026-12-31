/**
 * [INPUT]: Clerk Expo headless auth hooks (useSSO, useSignIn, useSignUp) and onboarding UI primitives.
 * [OUTPUT]: FirstEnvironmentAuth, email sign-in and a localized privacy policy link.
 * [POS]: Replaces Clerk's third-party AuthView inside first-environment onboarding.
 * [PROTOCOL]: Update this header when making changes.
 */

import { isClerkAPIResponseError, useSSO } from "@clerk/expo";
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
type AuthStage = "providers" | "otp";
type EmailFlowKind = "sign-in" | "sign-up";
type StartSsoFlow = ReturnType<typeof useSSO>["startSSOFlow"];
type LegacySignIn = NonNullable<ReturnType<typeof useSignIn>["signIn"]>;
type LegacySetActive = NonNullable<ReturnType<typeof useSignIn>["setActive"]>;
type LegacySignUp = NonNullable<ReturnType<typeof useSignUp>["signUp"]>;

const OTP_SLOTS = [0, 1, 2, 3, 4, 5] as const;

function isClerkNotFoundError(error: unknown): boolean {
  if (!isClerkAPIResponseError(error)) return false;
  return error.errors.some(
    (entry) =>
      entry.code === "form_identifier_not_found" || entry.code === "identifier_already_signed_in",
  );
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

async function startEmailCodeAttempt(
  signIn: LegacySignIn,
  signUp: LegacySignUp,
  targetEmail: string,
  messages: { readonly socialOnly: string; readonly sendFailed: string },
): Promise<
  | { readonly ok: true; readonly flow: EmailFlowKind }
  | { readonly ok: false; readonly error: string }
> {
  try {
    const attempt = await signIn.create({ identifier: targetEmail });
    const emailFactor = attempt.supportedFirstFactors?.find(
      (factor) => factor.strategy === "email_code" && "emailAddressId" in factor,
    );
    if (emailFactor && "emailAddressId" in emailFactor) {
      await signIn.prepareFirstFactor({
        strategy: "email_code",
        emailAddressId: emailFactor.emailAddressId,
      });
      return { ok: true, flow: "sign-in" };
    }
    return { ok: false, error: messages.socialOnly };
  } catch (caught) {
    if (isClerkNotFoundError(caught)) {
      try {
        await signUp.create({ emailAddress: targetEmail });
        await signUp.prepareEmailAddressVerification({ strategy: "email_code" });
        return { ok: true, flow: "sign-up" };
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
  flowKind: EmailFlowKind,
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

export function FirstEnvironmentAuth(props: { readonly onBack?: (() => void) | undefined }) {
  const gt = useGT();
  const policy = privacyPolicyUrl(useLocale());
  const { startSSOFlow } = useSSO();
  const { isLoaded: signInLoaded, signIn, setActive } = useSignIn();
  const { isLoaded: signUpLoaded, signUp } = useSignUp();

  const [stage, setStage] = useState<AuthStage>("providers");
  const [flowKind, setFlowKind] = useState<EmailFlowKind>("sign-in");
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
    if (stage === "otp") {
      setStage("providers");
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

  const prepareEmailCode = async (targetEmail: string, isResend: boolean) => {
    if (!signIn || !signUp) return;
    setBusyAction(isResend ? "resend" : "send-code");
    setError(null);
    setNotice(null);
    const outcome = await startEmailCodeAttempt(signIn, signUp, targetEmail, {
      socialOnly: gt`This account uses Apple or Google sign-in. Choose a provider above.`,
      sendFailed: gt`Could not send verification code.`,
    });
    if (outcome.ok) {
      setFlowKind(outcome.flow);
      setStage("otp");
      if (isResend) setNotice(gt`Sent a new verification code.`);
    } else {
      setError(outcome.error);
    }
    setBusyAction(null);
  };

  const handleSendCode = () => {
    if (!ready || busy) return;
    const trimmed = email.trim();
    if (!isLikelyEmailAddress(trimmed)) {
      setError(gt`Enter a valid email address.`);
      return;
    }
    setEmail(trimmed);
    setCode("");
    void prepareEmailCode(trimmed, false);
  };

  const handleVerifyCode = async (submittedCode = code) => {
    if (!ready || busy || !signIn || !signUp || !setActive) return;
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
      flowKind,
      normalized,
      {
        incomplete: gt`Verification could not be completed. Try again or use Apple or Google.`,
        invalid: gt`Invalid or expired code. Try again.`,
      },
    );
    if (nextError) setError(nextError);
    setBusyAction(null);
  };

  if (stage === "otp") {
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
              onPress={() => void prepareEmailCode(email, true)}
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
            returnKeyType="send"
            editable={ready && !busy}
            placeholder={gt`you@example.com`}
            value={email}
            onFocus={() => setEmailFocused(true)}
            onBlur={() => setEmailFocused(false)}
            onSubmitEditing={handleSendCode}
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
          label={gt`Send code`}
          trailingIcon="arrow.right"
          loading={busyAction === "send-code"}
          disabled={!ready || busy}
          onPress={handleSendCode}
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

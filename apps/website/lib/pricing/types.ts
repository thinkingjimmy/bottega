/**
 * [INPUT]: Has no runtime dependencies
 * [OUTPUT]: Exports PricingCatalog and nested section copy contracts for the /pricing/ route across all five locales
 * [POS]: Shared type contract enforcing structural parity across lib/pricing/{en,zh-cn,ja,fr,es}.ts
 * [PROTOCOL]: Update this header when making changes.
 */

export type PricingFaqGroupId = "plans" | "trial" | "payment";

export interface PricingPlanCard {
  readonly id: "free" | "basic" | "pro";
  readonly name: string;
  readonly badge?: string;
  readonly summary: string;
  readonly price: string;
  readonly unit: string;
  readonly features: readonly {
    readonly text: string;
    readonly kind: "included" | "highlight" | "excluded";
  }[];
  readonly cta: string;
  readonly note: string;
}

export interface PricingFaqItem {
  readonly question: string;
  readonly answer: string;
  readonly refundLinkLabel?: string;
}

export interface PricingFaqGroup {
  readonly id: PricingFaqGroupId;
  readonly title: string;
  readonly items: readonly PricingFaqItem[];
}

export interface PricingCatalog {
  readonly metaTitle: string;
  readonly metaDescription: string;
  readonly hero: {
    readonly title: string;
    readonly description: string;
    readonly note: string;
  };
  readonly plans: readonly [PricingPlanCard, PricingPlanCard, PricingPlanCard];
  readonly billingBar: readonly [string, string];
  readonly connect: {
    readonly title: string;
    readonly description: string;
    readonly switcherLabel: string;
    readonly basicTab: string;
    readonly proTab: string;
    readonly clientsHeading: string;
    readonly hostsHeadingBasic: string;
    readonly hostsHeadingPro: string;
    readonly arrowInLabel: string;
    readonly arrowSlot1Label: string;
    readonly arrowSlot2Label: string;
    readonly arrowSlot3Label: string;
    readonly clientPhoneTitle: string;
    readonly clientPhoneNote: string;
    readonly clientLaptopTitle: string;
    readonly clientLaptopNote: string;
    readonly hubTitle: string;
    readonly hubSubtitle: string;
    readonly hubCaption: string;
    readonly slot1Title: string;
    readonly slot1Note: string;
    readonly slot2EmptyTitle: string;
    readonly slot2EmptyNote: string;
    readonly slot3EmptyTitle: string;
    readonly slot3EmptyNote: string;
    readonly slot2ActiveTitle: string;
    readonly slot2ActiveNote: string;
    readonly slot3ActiveTitle: string;
    readonly slot3ActiveNote: string;
    readonly footBasic: string;
    readonly footPro: string;
    readonly footTransfer: string;
    readonly takeaways: readonly [
      { readonly title: string; readonly body: string },
      { readonly title: string; readonly body: string },
      { readonly title: string; readonly body: string },
    ];
  };
  readonly faq: {
    readonly title: string;
    readonly subtitle: string;
    readonly filterLabel: string;
    readonly allTab: string;
    readonly groups: readonly [PricingFaqGroup, PricingFaqGroup, PricingFaqGroup];
    readonly contactTitle: string;
    readonly contactDescription: string;
    readonly contactCta: string;
  };
}

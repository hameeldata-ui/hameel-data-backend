import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@shared": resolve(__dirname, "shared"),
      "@": resolve(__dirname, "client/src"),
    },
  },
  test: {
    environment: "node",
    include: ["server/**/*.test.ts"],
    // This repository is the backend export. Frontend source-layout tests and
    // live-database integration tests run in their respective environments.
    exclude: [
      "server/**/*integration.test.ts",
      "server/auth.logout.test.ts",
      "server/adminMobileInputs.test.ts",
      "server/appearance.test.ts",
      "server/customer-wallet-removal.test.ts",
      "server/customerLayout.test.ts",
      "server/customerLoadingOverlay.test.ts",
      "server/downloadCsv.test.ts",
      "server/ghana-removal.test.ts",
      "server/infoPages.test.ts",
      "server/localAuth.test.ts",
      "server/paystack.channels.test.ts",
      "server/paystack.config.test.ts",
      "server/providerManager.mapping.test.ts",
      "server/reconciliationHistory.test.ts",
      "server/refundReview.test.ts",
      "server/security.upgrade.test.ts",
      "server/settlementPresentation.test.ts",
      "server/theme.light.test.ts",
      "server/tiktokAdminLayout.test.ts",
      "server/walletPaymentAuth.test.ts",
      "server/browsingAccess.test.ts",
    ],
  },
});

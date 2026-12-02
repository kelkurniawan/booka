import type { Decorator } from "@storybook/nextjs-vite";
import { NextIntlClientProvider } from "next-intl";

import { idMessages } from "../../../messages/id";
import { idVisitorMessages } from "../../../messages/id/visitor";

import "./marketing.css";

/**
 * Dekorator story: token Coral dan katalog Indonesia (merchant untuk `billing`, pengunjung untuk
 * `landing`). Font General Sans tidak dimuat di Storybook, jadi jatuh ke sistem.
 */
export const withMarketing: Decorator = (Story) => (
  <NextIntlClientProvider locale="id" messages={{ ...idMessages, ...idVisitorMessages }}>
    <div className="marketing">
      <Story />
    </div>
  </NextIntlClientProvider>
);

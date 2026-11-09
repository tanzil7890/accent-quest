import type { Metadata, Viewport } from "next";
import { Nunito } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { ApiAuth } from "@/components/ApiAuth";
import "./globals.css";

const nunito = Nunito({
  variable: "--font-nunito",
  subsets: ["latin", "latin-ext"],
});

export const metadata: Metadata = {
  title: "Accent Quest — Master the American Accent",
  description:
    "Level up your American English accent with daily, game-style speaking practice. You graduate each level only when your pronunciation measurably improves.",
};

export const viewport: Viewport = {
  themeColor: "#4f5bff",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${nunito.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <ClerkProvider
          signInUrl="/sign-in"
          signUpUrl="/sign-up"
          signInFallbackRedirectUrl="/learn"
          signUpFallbackRedirectUrl="/onboarding"
          appearance={{
            variables: {
              colorPrimary: "#4f5bff",
              fontFamily: "var(--font-nunito), ui-rounded, system-ui, sans-serif",
              borderRadius: "1rem",
            },
          }}
        >
          <ApiAuth />
          {children}
        </ClerkProvider>
      </body>
    </html>
  );
}

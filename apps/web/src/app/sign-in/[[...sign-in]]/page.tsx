import { SignIn } from "@clerk/nextjs";
import { AuthScreen } from "@/components/AuthScreen";

export default function SignInPage() {
  return (
    <AuthScreen title="Welcome back" subtitle="Sign in to continue your accent journey.">
      <SignIn />
    </AuthScreen>
  );
}

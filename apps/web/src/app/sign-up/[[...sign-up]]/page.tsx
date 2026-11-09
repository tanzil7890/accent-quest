import { SignUp } from "@clerk/nextjs";
import { AuthScreen } from "@/components/AuthScreen";

export default function SignUpPage() {
  return (
    <AuthScreen title="Create your account" subtitle="Your progress is saved to your account, on any device.">
      <SignUp />
    </AuthScreen>
  );
}

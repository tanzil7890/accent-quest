import { redirect } from "next/navigation";

/** Role-plays live in Practice now, each also a live call with Pip (a role-play is /roleplay/[scenario]). */
export default function RoleplaysPage() {
  return redirect("/practice");
}

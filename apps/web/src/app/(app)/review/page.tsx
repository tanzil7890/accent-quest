import { redirect } from "next/navigation";

/** Daily review lives in Practice now (the session itself is /review/session). */
export default function ReviewPage() {
  redirect("/practice");
}

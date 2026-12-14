import Recruitment from "@/components/Recruitment";
export const metadata = { title: "Jobs", robots: { index: true } };
export default function Page() {
  return <Recruitment view="jobs" />;
}

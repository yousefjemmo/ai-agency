import OfficeView from "@/components/office/OfficeView";
import { PageHeader } from "@/components/ui";

export default function OfficePage() {
  return (
    <>
      <PageHeader title="Virtual Office" subtitle="Your AI team at work, live. Every movement comes from real agent activity." />
      <OfficeView />
    </>
  );
}

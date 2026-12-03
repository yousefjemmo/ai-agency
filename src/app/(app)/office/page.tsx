import OfficeView from "@/components/office/OfficeView";
import { PageHeader } from "@/components/ui";

export default function OfficePage() {
  return (
    <>
      <PageHeader title="Office" subtitle="Your team at work, live. A character only moves when its agent really does something." />
      <OfficeView />
    </>
  );
}

import { Construction } from "lucide-react";
import PageHeader from "@/components/layout/PageHeader";

interface PlaceholderPageProps {
  title: string;
  description: string;
}

export default function PlaceholderPage({ title, description }: PlaceholderPageProps) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] animate-fade-in-up">
      <div className="w-16 h-16 rounded-2xl bg-primary shadow-card flex items-center justify-center mb-4">
        <Construction className="w-7 h-7 text-primary-foreground" strokeWidth={1.75} />
      </div>
      <PageHeader className="mb-0 flex-col items-center text-center [&>div]:flex [&>div]:flex-col [&>div]:items-center" eyebrow="Em construção" title={title} description={description} />
    </div>
  );
}

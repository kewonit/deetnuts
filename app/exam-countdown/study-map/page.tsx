import LazyStudyMap from "@/components/timekeeper/LazyStudyMap";
import JsonLd from "@/components/timekeeper/JsonLd";
import { pageSchema, timekeeperMetadata } from "@/lib/timekeeper/metadata";
export const metadata = timekeeperMetadata(
  "/exam-countdown/study-map",
  "Live Study Map | Study Together Across India",
  "See fellow students preparing for competitive exams across India. Select your exam, track its countdown and join a live study session with an approximate city location.",
);
export default function Page() {
  return (
    <main className="max-w-7xl mx-auto p-3 sm:p-4 lg:p-8">
      <JsonLd
        value={pageSchema(
          "/exam-countdown/study-map",
          "Live Study Map",
          "Study together with students across India using an approximate city location.",
        )}
      />
      <h1 className="font-serif italic text-xl mb-6">🗺️ Live Study Map</h1>
      <LazyStudyMap eager />
    </main>
  );
}

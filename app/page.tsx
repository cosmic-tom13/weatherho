import ModelBoardGrid from "@/components/ModelBoardGrid";

export default function Home() {
  return (
    <main className="wrap">
      <div className="subtitle">
        WeatherHQ · daily model high/low temperature guidance for the RDU market
      </div>
      <ModelBoardGrid />
    </main>
  );
}

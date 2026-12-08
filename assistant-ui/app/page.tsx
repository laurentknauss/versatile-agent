import { Assistant } from "./assistant";

export default function Home() {
  return (
    <main className="h-dvh">
      <Assistant
        hotelSearchEnabled={process.env.NODE_ENV === 'development' && process.env.HOTEL_SEARCH_LOCAL === 'true'}
      />
    </main>
  );
}

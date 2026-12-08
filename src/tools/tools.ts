import { coinGeckoMarketTool, coinGeckoPriceTool } from './geckoTool';
import { openWeatherMapTool } from './weatherTool';
import { ALL_STRIPE_TOOLS } from './stripeTool';
import { randomNumberTool } from './randomNumberTool';
import { currentTimeTool } from './currentTimeTool';
import { tavilySearchTool } from './tavilyTool';
import { tmdbSearchTool } from './movieTool';
import { deleteMemoryTool, recallMemoriesTool, saveMemoryTool } from './memoryTools';
import { readPdfTool } from './pdfReader';
import { flightTrackerTool } from './flightTool';
import { airportBoardTool } from './airportBoardTool';
import { aviationLookupTool } from './aviationLookupTool';
import { hotelSearchTool } from './hotelSearchTool';

export const ALL_TOOLS_LIST = [
  openWeatherMapTool,
  coinGeckoPriceTool,
  coinGeckoMarketTool,
  flightTrackerTool,
  airportBoardTool,
  aviationLookupTool,
  // L'outil prépare seulement la recherche ; la clé Google reste dans le frontend local.
  ...(process.env.HOTEL_SEARCH_LOCAL === 'true' ? [hotelSearchTool] : []),
  randomNumberTool,
  tmdbSearchTool,
  currentTimeTool,
  tavilySearchTool,
  readPdfTool,
  ...ALL_STRIPE_TOOLS,
  // Long-term memory tools — backed by the project's own store
  // (`src/memory/memoryStore.ts`: local MongoDB in dev, MongoDB Atlas in prod).
  saveMemoryTool,
  recallMemoriesTool,
  deleteMemoryTool,
];

import { tool } from '@langchain/core/tools';
import { hotelSearchOutputSchema, hotelSearchRequestSchema } from './hotelSearchSchema';

/**
 * L'agent ne détient aucune clé Google : il prépare la recherche et le frontend
 * local interroge Google Places. Aucun contenu Google ne passe dans les traces.
 */
export const hotelSearchTool = tool(
  async (query) => hotelSearchOutputSchema.parse({ type: 'hotel_search', status: 'ready', query }),
  {
    name: 'hotelSearch',
    description:
      'Prepare a hotel search for the user interface. For an overly vague request, ask once for relevant missing preferences: city, neighbourhood or landmark, hotel star classification and nightly budget with currency. Do not ask again for information already given, and proceed after the answer. Include a specified neighbourhood or landmark in city. The frontend performs the search separately; this tool returns no hotel names, photos, star classification, nightly prices or availability, and cannot verify star or budget criteria.',
    schema: hotelSearchRequestSchema,
  }
);

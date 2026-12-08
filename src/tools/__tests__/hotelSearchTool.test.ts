import { describe, expect, it } from 'vitest';
import { hotelSearchTool } from '../hotelSearchTool';
import { hotelSearchOutputSchema } from '../hotelSearchSchema';

describe('hotelSearchTool', () => {
  it('validates destinations and limits', () => {
    expect(hotelSearchTool.schema.safeParse({ city: '  ' }).success).toBe(false);
    expect(hotelSearchTool.schema.safeParse({ city: 'Paris', limit: 0 }).success).toBe(false);
    expect(hotelSearchTool.schema.safeParse({ city: 'Paris', limit: 7 }).success).toBe(false);
    expect(
      hotelSearchTool.schema.safeParse({ city: 'Paris', country: 'France', limit: 3 }).success
    ).toBe(true);
  });

  it('prepares search parameters without requiring a Google key or returning invented results', async () => {
    const result = await hotelSearchTool.invoke({ city: ' Paris ', country: 'France', limit: 3 });
    expect(hotelSearchOutputSchema.parse(result)).toEqual({
      type: 'hotel_search',
      status: 'ready',
      query: { city: 'Paris', country: 'France', limit: 3 },
    });
  });

  it('preserves the structured output inside a LangChain ToolMessage', async () => {
    const message = await hotelSearchTool.invoke({
      type: 'tool_call',
      id: 'call-1',
      name: 'hotelSearch',
      args: { city: 'Paris' },
    });
    expect(typeof message.content).toBe('string');
    expect(hotelSearchOutputSchema.parse(JSON.parse(message.content as string))).toEqual({
      type: 'hotel_search',
      status: 'ready',
      query: { city: 'Paris' },
    });
  });
});

import { NextResponse } from 'next/server';

export async function GET() {
  const apiKey = process.env.MICROCMS_API_KEY;
  
  if (!apiKey) {
    return NextResponse.json({ error: 'API Key is missing' }, { status: 500 });
  }

  try {
    const contents: unknown[] = [];
    const limit = 100;
    let totalCount = 0;
    do {
      const params = new URLSearchParams({ filters: 'schedule[equals]true', limit: String(limit), offset: String(contents.length) });
      const res = await fetch(`https://ananda.microcms.io/api/v1/news?${params}`, {
        headers: { 'X-MICROCMS-API-KEY': apiKey },
        next: { revalidate: 60 },
      });
      if (!res.ok) throw new Error('Failed to fetch schedules');
      const data = await res.json();
      contents.push(...data.contents);
      totalCount = data.totalCount;
      if (data.contents.length === 0) break;
    } while (contents.length < totalCount);

    return NextResponse.json({ contents });
  } catch (error) {
    console.error('Error fetching schedules:', error);
    return NextResponse.json({ contents: [] }); // エラー時は空配列を返すなど
  }
}

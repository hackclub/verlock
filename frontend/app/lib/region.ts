const PROBE_REGIONS: Record<string, string> = {
  arn1: "eu-north-1",
  bom1: "ap-south-1",
  cdg1: "eu-west-3",
  cle1: "us-east-2",
  cpt1: "af-south-1",
  dub1: "eu-west-1",
  fra1: "eu-central-1",
  gru1: "sa-east-1",
  hkg1: "ap-east-1",
  hnd1: "ap-northeast-1",
  iad1: "us-east-1",
  icn1: "ap-northeast-2",
  kix1: "ap-northeast-3",
  lhr1: "eu-west-2",
  pdx1: "us-west-2",
  sfo1: "us-west-1",
  sin1: "ap-southeast-1",
  syd1: "ap-southeast-2",
  yul1: "ca-central-1",
};

const DEFAULT_REGION = "iad1";
const PROBE_TIMEOUT_MS = 1800;

interface Timing {
  region: string;
  milliseconds: number;
}

async function probe(region: string, awsRegion: string): Promise<Timing | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const url = `https://s3.${awsRegion}.amazonaws.com/verlock-ping-${crypto.randomUUID()}/`;
    const options: RequestInit = {
      method: "HEAD",
      mode: "no-cors",
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    };
    await fetch(url, options);
    const start = performance.now();
    await fetch(url, options);
    return { region, milliseconds: performance.now() - start };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function findFastestSandboxRegion(): Promise<string> {
  const results = await Promise.all(
    Object.entries(PROBE_REGIONS).map(([region, aws]) => probe(region, aws)),
  );
  const timings = results.filter((t): t is Timing => t !== null);
  timings.sort((a, b) => a.milliseconds - b.milliseconds);
  return timings[0]?.region ?? DEFAULT_REGION;
}

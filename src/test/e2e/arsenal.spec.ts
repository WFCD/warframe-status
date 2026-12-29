import { ProfileController } from '@controllers/profile.controller';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ProfileService } from '@services/profile.service';
import { expect } from 'chai';
import { request } from 'chai-http';

describe('Arsenal endpoint with the real parser', () => {
  let app: INestApplication;

  before(async () => {
    const module = await Test.createTestingModule({
      controllers: [ProfileController],
      providers: [
        { provide: 'PROFILE_SERVICE', useClass: ProfileService },
        {
          provide: 'TWITCH_CACHE_SERVICE',
          useValue: { getToken: async () => 'test-only' },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  after(async () => {
    await app?.close();
  });

  const getArsenal = async (payload: object) => {
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = async (input, init) => {
        // The full suite also runs background fetches in this process.
        const headers = new Headers(
          init?.headers ??
            (input instanceof Request ? input.headers : undefined),
        );
        const url = input instanceof Request ? input.url : String(input);
        if (
          headers.get('Authorization') === 'Bearer test-only' ||
          url.includes('/twitch/getActiveLoadout.php')
        ) {
          return Response.json(payload);
        }
        return originalFetch(input, init);
      };
      return await request
        .execute(app.getHttpServer())
        .get('/profile/test/arsenal');
    } finally {
      globalThis.fetch = originalFetch;
    }
  };

  it('parses account, warframe and installed mod from a DE response', async () => {
    const res = await getArsenal({
      accountInfo: {
        playerName: 'Test',
        masteryRank: 10,
        lastUpdated: 1700000000,
        glyph: '/Lotus/TestGlyph',
      },
      loadOuts: {
        NORMAL: {
          warframe: {
            uniqueName: '/Lotus/Powersuits/Excalibur/Excalibur',
            upgrades: [
              {
                uniqueName: '/Lotus/Upgrades/Mods/Warframe/AvatarHealthMaxMod',
                rank: 4,
              },
            ],
          },
        },
        ARCHWING: {},
        DATAKNIFE: {},
        OPERATOR: {},
        SENTINEL: {},
      },
    });

    expect(res.status).to.equal(200);
    expect(res.body.account).to.include({ name: 'Test', masteryRank: 10 });
    const frame = res.body.loadout.warframe;
    expect(frame.warframe.name).to.equal('Excalibur');
    expect(frame.upgrades.mods[0].name).to.equal('Vitality');
  });

  it('keeps the missing-account response distinct from a valid loadout', async () => {
    const res = await getArsenal({});
    expect(res.status).to.equal(404);
    expect(res.body).to.deep.equal({ error: 'No Result', code: 404 });
  });
});

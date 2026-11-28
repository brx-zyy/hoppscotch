import { mockDeep, mockReset } from 'jest-mock-extended';
import * as E from 'fp-ts/Either';
import { PrismaService } from 'src/prisma/prisma.service';
import { PubSubService } from 'src/pubsub/pubsub.service';
import { TeamService } from 'src/team/team.service';
import { TeamCollectionService } from './team-collection.service';

/**
 * Service-level authorization probe for exportCollectionToJSONObject.
 *
 * Important scope: this test does not execute GraphQL guards or authenticate a
 * real user. It isolates the service boundary and checks whether the supplied
 * teamID is enforced against the owner of the root collection fetched by ID.
 */
describe('TeamCollectionService cross-team export authorization probe', () => {
  const prisma = mockDeep<PrismaService>();
  const pubsub = mockDeep<PubSubService>();
  const teamService = mockDeep<TeamService>();
  const service = new TeamCollectionService(prisma, pubsub, teamService);

  beforeEach(() => {
    mockReset(prisma);
    mockReset(pubsub);
    mockReset(teamService);
  });

  it('returns Team B root collection data when invoked with Team A and Team B collection IDs', async () => {
    const victimCollection = {
      id: 'victim-collection-team-b',
      teamID: 'team-b',
      parentID: null,
      title: 'Victim collection',
      orderIndex: 1,
      data: {
        headers: [{ key: 'Authorization', value: 'LEAK_MARKER_TEAM_B_SECRET' }],
      },
      createdOn: new Date('2026-01-01T00:00:00.000Z'),
      updatedOn: new Date('2026-01-01T00:00:00.000Z'),
    };

    prisma.teamCollection.findUniqueOrThrow.mockResolvedValueOnce(
      victimCollection as any,
    );
    prisma.teamCollection.findMany.mockResolvedValueOnce([]);
    prisma.teamRequest.findMany.mockResolvedValueOnce([]);

    const result = await service.exportCollectionToJSONObject(
      'team-a',
      'victim-collection-team-b',
    );

    expect(E.isRight(result)).toBe(true);
    if (E.isRight(result)) {
      // The observed disclosure is specifically the root collection's data.
      // Child collections and requests remain filtered by the supplied teamID.
      expect(result.right).toMatchObject({
        id: 'victim-collection-team-b',
        name: 'Victim collection',
        folders: [],
        requests: [],
        data: JSON.stringify({
          headers: [
            { key: 'Authorization', value: 'LEAK_MARKER_TEAM_B_SECRET' },
          ],
        }),
      });
      expect(result.right.data).toContain('LEAK_MARKER_TEAM_B_SECRET');
    }

    // This is the vulnerable lookup shape: collection ID only, without teamID.
    expect(prisma.teamCollection.findUniqueOrThrow).toHaveBeenCalledTimes(1);
    expect(prisma.teamCollection.findUniqueOrThrow).toHaveBeenCalledWith({
      where: { id: 'victim-collection-team-b' },
    });
    expect(prisma.teamCollection.findMany).toHaveBeenCalledWith({
      where: { teamID: 'team-a', parentID: 'victim-collection-team-b' },
      orderBy: { orderIndex: 'asc' },
    });
    expect(prisma.teamRequest.findMany).toHaveBeenCalledWith({
      where: { teamID: 'team-a', collectionID: 'victim-collection-team-b' },
      orderBy: { orderIndex: 'asc' },
    });
  });
});

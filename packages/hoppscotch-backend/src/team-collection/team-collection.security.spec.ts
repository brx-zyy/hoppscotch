import { mockDeep, mockReset } from 'jest-mock-extended';
import * as E from 'fp-ts/Either';
import { PrismaService } from 'src/prisma/prisma.service';
import { PubSubService } from 'src/pubsub/pubsub.service';
import { TeamService } from 'src/team/team.service';
import { TeamCollectionService } from './team-collection.service';

/**
 * Security regression probe:
 * the resolver authorizes the caller against teamID, but the export service
 * fetches the root collection by collectionID without binding it to teamID.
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

  it('checks whether a Team A export can include Team B collection-level data', async () => {
    const victimCollection = {
      id: 'victim-collection-team-b',
      teamID: 'team-b',
      parentID: null,
      title: 'Victim collection',
      orderIndex: 1,
      data: {
        headers: [{ key: 'Authorization', value: 'LEAK_MARKER_TEAM_B_SECRET' }],
      },
      createdOn: new Date(),
      updatedOn: new Date(),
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
      expect(result.right.data).toContain('LEAK_MARKER_TEAM_B_SECRET');
    }

    // Record the critical missing ownership predicate on the collection lookup.
    expect(prisma.teamCollection.findUniqueOrThrow).toHaveBeenCalledWith({
      where: { id: 'victim-collection-team-b' },
    });
  });
});

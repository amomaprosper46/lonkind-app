'use client';

import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Users, PlusCircle, Loader2, Lock, Link2, ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { db } from '@/lib/firebase';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { toast } from '@/hooks/use-toast';
import CreateGroupDialog from './create-group-dialog';
import type { CurrentUser } from './social-dashboard';
import Link from 'next/link';
import { type GroupRecord, parseSharedGroupId } from '@/lib/group-utils';

export type Group = GroupRecord;

export default function GroupsView({
  currentUser,
  onGroupSelect,
}: {
  currentUser: CurrentUser;
  onGroupSelect: (groupId: string) => void;
}) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [sharedLinkInput, setSharedLinkInput] = useState('');

  useEffect(() => {
    if (!currentUser?.uid) return;
    setIsLoading(true);
    const groupsRef = collection(db, 'groups');
    // Only show groups the user belongs to so private/unlisted groups cannot be discovered without a shared link
    const q = query(groupsRef, where('members', 'array-contains', currentUser.uid));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const groupsList = snapshot.docs
          .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() } as Group))
          .sort((a, b) => Number(b.memberCount || 0) - Number(a.memberCount || 0));
        setGroups(groupsList);
        setIsLoading(false);
      },
      (error) => {
        console.error('Error fetching groups:', error);
        toast({ variant: 'destructive', title: 'Error', description: 'Could not fetch your groups.' });
        setIsLoading(false);
      }
    );

    return () => unsubscribe();
  }, [currentUser?.uid]);

  const handleOpenSharedGroupLink = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedId = parseSharedGroupId(sharedLinkInput);
    if (!parsedId) {
      toast({
        variant: 'destructive',
        title: 'Invalid Group Link',
        description: 'Paste a shared Lonkind group link or group ID to open it.',
      });
      return;
    }
    setSharedLinkInput('');
    onGroupSelect(parsedId);
  };

  return (
    <main className="col-span-9">
      {currentUser && (
        <CreateGroupDialog
          isOpen={isCreateOpen}
          onOpenChange={setIsCreateOpen}
          currentUser={currentUser}
          onGroupCreated={(groupId) => onGroupSelect(groupId)}
        />
      )}
      <header className="mb-6 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4">
        <div>
          <h1 className="text-3xl sm:text-4xl font-bold flex items-center gap-3">
            <Users /> Your Groups
          </h1>
          <p className="text-muted-foreground mt-1.5 text-sm">
            Groups stay private and can only be opened through invites or a shared group link.
          </p>
        </div>
        <Button onClick={() => setIsCreateOpen(true)} className="shrink-0">
          <PlusCircle className="mr-2 h-4 w-4" /> Create New Group
        </Button>
      </header>

      <Card className="mb-6">
        <CardContent className="p-4">
          <form onSubmit={handleOpenSharedGroupLink} className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Link2 className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={sharedLinkInput}
                onChange={(e) => setSharedLinkInput(e.target.value)}
                placeholder="Paste a shared group link or group ID to join..."
                aria-label="Paste a shared group link or group ID"
                className="pl-9"
              />
            </div>
            <Button type="submit" variant="secondary" disabled={!sharedLinkInput.trim()}>
              Open Group <ArrowRight className="ml-1.5 h-4 w-4" />
            </Button>
          </form>
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="flex justify-center items-center p-8">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      ) : groups.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="p-10 text-center space-y-3">
            <Lock className="h-8 w-8 mx-auto text-muted-foreground" />
            <h2 className="text-lg font-semibold">No groups joined yet</h2>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Create your own group or open one using a shared link from a friend or admin.
            </p>
            <Button onClick={() => setIsCreateOpen(true)}>
              <PlusCircle className="mr-2 h-4 w-4" /> Create Group
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {groups.map((group) => (
            <Card key={group.id} className="overflow-hidden flex flex-col hover:shadow-lg transition-shadow">
              <Link
                href={`/?view=group-details&groupId=${encodeURIComponent(group.id)}`}
                onClick={(e) => {
                  e.preventDefault();
                  onGroupSelect(group.id);
                }}
                className="flex flex-col flex-grow"
              >
                <div
                  className="h-32 w-full bg-cover bg-center"
                  style={{ backgroundImage: `url(${group.coverUrl})` }}
                  data-ai-hint="group cover image"
                />
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="line-clamp-1">{group.name}</CardTitle>
                    <Badge variant="outline" className="shrink-0 text-[10px] gap-1">
                      <Lock className="h-3 w-3" /> Invite Only
                    </Badge>
                  </div>
                  <CardDescription className="line-clamp-2">{group.description}</CardDescription>
                </CardHeader>
                <CardContent className="flex-grow">
                  <div className="flex items-center space-x-2">
                    <Badge variant="secondary">{group.memberCount} members</Badge>
                  </div>
                </CardContent>
                <CardFooter>
                  <Button className="w-full" variant="secondary">
                    Open Group
                  </Button>
                </CardFooter>
              </Link>
            </Card>
          ))}
        </div>
      )}
    </main>
  );
}

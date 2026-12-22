'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2, Send, BadgeCheck, Languages, Coins, MoreHorizontal, Flag } from 'lucide-react';
import { db } from '@/lib/firebase';
import { collection, query, orderBy, onSnapshot, Timestamp, doc, getDoc } from 'firebase/firestore';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import UnifiedReportDialog from './unified-report-dialog';
import { formatDistanceToNow } from 'date-fns';
import type { Post } from './post-card';
import Link from 'next/link';
import { postAuthedJson } from '@/lib/authed-fetch';
import { toast } from '@/hooks/use-toast';
import TipDialog from './tip-dialog';
import { useLiveUserProfile } from '@/hooks/use-live-user-profile';

interface Comment {
    id: string;
    text: string;
    author: {
        uid: string;
        name: string;
        handle: string;
        avatarUrl: string;
        isProfessional?: boolean;
    };
    timestamp: Timestamp;
}

interface CurrentUser {
    uid: string;
    name: string;
    handle: string;
    avatarUrl: string;
    email: string;
}

interface CommentSheetProps {
    post: Post | null;
    onOpenChange: (isOpen: boolean) => void;
    onCommentSubmit: (postId: string, commentText: string) => Promise<boolean>;
    currentUser: CurrentUser;
    blockedUids?: Set<string>;
}

function CommentItemRow({
    comment,
    currentUser,
    translatingCommentId,
    translatedComments,
    showOriginalComment,
    onTranslate,
    getCommentText,
    onTip,
    onReport,
}: {
    comment: Comment;
    currentUser: CurrentUser;
    translatingCommentId: string | null;
    translatedComments: Map<string, string>;
    showOriginalComment: Set<string>;
    onTranslate: (comment: Comment) => void;
    getCommentText: (comment: Comment) => string;
    onTip: (author: Comment['author']) => void;
    onReport: (comment: Comment, author: Comment['author']) => void;
}) {
    const liveAuthor = useLiveUserProfile(
        comment.author?.uid,
        comment.author?.avatarUrl,
        comment.author?.name,
        comment.author?.handle
    );

    const resolvedAuthor: Comment['author'] = {
        ...comment.author,
        name: liveAuthor.name,
        handle: liveAuthor.handle,
        avatarUrl: liveAuthor.avatarUrl,
        isProfessional: liveAuthor.isProfessional ?? comment.author?.isProfessional,
    };

    return (
        <div className="flex gap-3">
            <Link href={`/profile/${resolvedAuthor.handle}`}>
                <Avatar className="h-9 w-9">
                    <AvatarImage src={resolvedAuthor.avatarUrl} alt={resolvedAuthor.name} data-ai-hint="user avatar" />
                    <AvatarFallback>{resolvedAuthor.name.charAt(0)}</AvatarFallback>
                </Avatar>
            </Link>
            <div className="flex-1">
                <div className="bg-muted rounded-lg px-4 py-2">
                    <div className="flex justify-between items-center">
                        <div className="flex items-center gap-1">
                            <Link href={`/profile/${resolvedAuthor.handle}`} className="font-semibold text-sm hover:underline">
                                {resolvedAuthor.name}
                            </Link>
                            {(resolvedAuthor.isProfessional || resolvedAuthor.handle === 'admin_lonkind') && (
                                <BadgeCheck className="h-4 w-4 text-primary" />
                            )}
                        </div>
                        <div className="flex items-center gap-1.5">
                            <p className="text-xs text-muted-foreground">
                                {comment.timestamp ? formatDistanceToNow(comment.timestamp.toDate(), { addSuffix: true }) : ''}
                            </p>
                            {resolvedAuthor.uid !== currentUser.uid && (
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            aria-label="Comment options"
                                            className="h-6 w-6 rounded-full text-muted-foreground hover:text-foreground"
                                        >
                                            <MoreHorizontal className="h-3.5 w-3.5" />
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="rounded-xl">
                                        <DropdownMenuItem
                                            onClick={() => onReport(comment, resolvedAuthor)}
                                            className="text-destructive cursor-pointer font-semibold"
                                        >
                                            <Flag className="mr-2 h-3.5 w-3.5" />
                                            Report
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            )}
                        </div>
                    </div>
                    <p className="text-sm mt-1 whitespace-pre-wrap">{getCommentText(comment)}</p>

                    <div className="mt-1">
                        {translatingCommentId === comment.id ? (
                            <div className="flex items-center gap-1 text-xs text-muted-foreground">
                                <Loader2 className="h-3 w-3 animate-spin" /> Translating...
                            </div>
                        ) : (
                            <Button variant="link" size="sm" className="p-0 h-auto text-xs" onClick={() => onTranslate(comment)}>
                                <Languages className="mr-1 h-3 w-3" />
                                {translatedComments.has(comment.id)
                                    ? showOriginalComment.has(comment.id)
                                        ? 'Show translation'
                                        : 'Show original'
                                    : 'Translate'}
                            </Button>
                        )}
                        {resolvedAuthor.uid !== currentUser.uid && (
                            <Button
                                variant="link"
                                size="sm"
                                className="p-0 h-auto text-xs ml-4 text-muted-foreground hover:text-primary"
                                onClick={() => onTip(resolvedAuthor)}
                            >
                                <Coins className="mr-1 h-3 w-3" />
                                Tip
                            </Button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function CommentSheet({ post, onOpenChange, onCommentSubmit, currentUser, blockedUids }: CommentSheetProps) {
    const [comments, setComments] = useState<Comment[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [newComment, setNewComment] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    
    const [translatedComments, setTranslatedComments] = useState<Map<string, string>>(new Map());
    const [translatingCommentId, setTranslatingCommentId] = useState<string | null>(null);
    const [showOriginalComment, setShowOriginalComment] = useState<Set<string>>(new Set());
    const [tipRecipient, setTipRecipient] = useState<Comment['author'] | null>(null);
    const [reportCommentTarget, setReportCommentTarget] = useState<{
        comment: Comment;
        author: Comment['author'];
    } | null>(null);

    useEffect(() => {
        if (post) {
            setIsLoading(true);
            const commentsRef = collection(db, 'posts', post.id, 'comments');
            const q = query(commentsRef, orderBy('timestamp', 'asc'));

            const unsubscribe = onSnapshot(q, (snapshot) => {
                const commentsList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Comment));
                setComments(commentsList);
                setIsLoading(false);
                // Clear translations when post changes
                setTranslatedComments(new Map());
                setShowOriginalComment(new Set());
                setTranslatingCommentId(null);
            });

            return () => unsubscribe();
        }
    }, [post]);
    
    const handleFormSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newComment.trim() || !post) return;
        
        setIsSubmitting(true);
        try {
            const postAuthorUid = post.author?.uid;
            if (postAuthorUid && currentUser?.uid && postAuthorUid !== currentUser.uid) {
                const [blockedByAuthor, blockedAuthor] = await Promise.all([
                    getDoc(doc(db, 'blocks', `${postAuthorUid}_${currentUser.uid}`)).catch(() => null),
                    getDoc(doc(db, 'blocks', `${currentUser.uid}_${postAuthorUid}`)).catch(() => null),
                ]);
                if (blockedByAuthor?.exists() || blockedAuthor?.exists() || blockedUids?.has(postAuthorUid)) {
                    toast({
                        variant: 'destructive',
                        title: 'Action Unavailable',
                        description: 'You cannot comment on posts from a blocked user.',
                    });
                    setIsSubmitting(false);
                    return;
                }
            }
            const success = await onCommentSubmit(post.id, newComment);
            if(success) {
                setNewComment('');
            }
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleTranslateComment = async (comment: Comment) => {
        const { id, text } = comment;
        if (translatedComments.has(id)) {
            setShowOriginalComment(prev => {
                const newSet = new Set(prev);
                if (newSet.has(id)) {
                    newSet.delete(id);
                } else {
                    newSet.add(id);
                }
                return newSet;
            });
            return;
        }

        setTranslatingCommentId(id);
        try {
            const res = await postAuthedJson<{ success?: boolean; translation?: string }>('/api/ai/tools', {
                action: 'translate_text',
                text,
            });
            const translation = res.data?.translation;
            if (!res.ok || !translation) {
                throw new Error('Could not translate the comment.');
            }
            setTranslatedComments(prev => new Map(prev).set(id, translation));
            setShowOriginalComment(prev => {
                const newSet = new Set(prev);
                newSet.delete(id);
                return newSet;
            });
        } catch (error) {
            console.error("Translation error:", error);
            toast({ variant: 'destructive', title: 'Translation Failed', description: 'Could not translate the comment.' });
        } finally {
            setTranslatingCommentId(null);
        }
    };

    const getCommentText = (comment: Comment) => {
        if (showOriginalComment.has(comment.id) || !translatedComments.has(comment.id)) {
            return comment.text;
        }
        return translatedComments.get(comment.id) || comment.text;
    }


    return (
        <Sheet open={!!post} onOpenChange={onOpenChange}>
            <SheetContent className="flex flex-col p-0" side="right">
                {post ? (
                    <>
                        {tipRecipient && (
                            <TipDialog 
                                isOpen={!!tipRecipient} 
                                onOpenChange={(open) => !open && setTipRecipient(null)} 
                                currentUser={currentUser} 
                                recipient={tipRecipient} 
                            />
                        )}
                        {reportCommentTarget && (
                            <UnifiedReportDialog
                                isOpen={!!reportCommentTarget}
                                onClose={() => setReportCommentTarget(null)}
                                reporterUid={currentUser.uid}
                                reporterName={currentUser.name || 'Community Member'}
                                reporterHandle={currentUser.handle || 'anonymous'}
                                targetType="comment"
                                targetId={reportCommentTarget.comment.id}
                                targetOwnerUid={reportCommentTarget.author.uid || 'unknown'}
                                targetAuthorHandle={reportCommentTarget.author.handle}
                                targetContentSnippet={reportCommentTarget.comment.text}
                            />
                        )}
                        <SheetHeader className="p-6 pb-4 border-b">
                            <SheetTitle>Comments on {post.author.name}'s post</SheetTitle>
                            <SheetDescription>
                                Join the conversation.
                            </SheetDescription>
                        </SheetHeader>

                        <ScrollArea className="flex-1">
                            <div className="p-6 space-y-6">
                                {isLoading ? (
                                    <div className="flex justify-center items-center py-8">
                                        <Loader2 className="h-8 w-8 animate-spin text-primary" />
                                    </div>
                                ) : comments.filter((c) => !blockedUids?.has(c.author?.uid)).length > 0 ? (
                                    comments
                                        .filter((c) => !blockedUids?.has(c.author?.uid))
                                        .map(comment => (
                                        <CommentItemRow
                                            key={comment.id}
                                            comment={comment}
                                            currentUser={currentUser}
                                            translatingCommentId={translatingCommentId}
                                            translatedComments={translatedComments}
                                            showOriginalComment={showOriginalComment}
                                            onTranslate={handleTranslateComment}
                                            getCommentText={getCommentText}
                                            onTip={(author) => setTipRecipient(author)}
                                            onReport={(c, author) => setReportCommentTarget({ comment: c, author })}
                                        />
                                    ))
                                ) : (
                                    <div className="text-center text-muted-foreground py-16">
                                        <p className="font-semibold">No comments yet</p>
                                        <p className="text-sm">Be the first to comment.</p>
                                    </div>
                                )}
                            </div>
                        </ScrollArea>

                        <div className="p-4 bg-background border-t">
                             <form onSubmit={handleFormSubmit} className="flex items-center gap-2">
                                <Avatar className="h-9 w-9">
                                    <AvatarImage src={currentUser.avatarUrl} alt={currentUser.name} data-ai-hint="user avatar" />
                                    <AvatarFallback>{currentUser.name.charAt(0)}</AvatarFallback>
                                </Avatar>
                                <Input 
                                    placeholder="Write a comment..." 
                                    value={newComment}
                                    onChange={(e) => setNewComment(e.target.value)}
                                    disabled={isSubmitting}
                                    className="flex-1"
                                />
                                <Button type="submit" size="icon" disabled={isSubmitting || !newComment.trim()}>
                                    {isSubmitting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5"/>}
                                </Button>
                            </form>
                        </div>
                    </>
                ) : (
                    <div className="flex items-center justify-center h-full">
                        <Loader2 className="h-8 w-8 animate-spin text-primary" />
                    </div>
                )}
            </SheetContent>
        </Sheet>
    );
}

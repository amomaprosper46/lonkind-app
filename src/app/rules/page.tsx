
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { CheckCircle, ShieldCheck, UserCheck, UploadCloud, Smartphone, FileText } from 'lucide-react';
import Image from 'next/image';
import { Separator } from '@/components/ui/separator';

export default function RulesPage() {
  return (
    <div className="min-h-screen bg-secondary">
      <header className="sticky top-0 z-40 w-full border-b bg-background">
        <div className="container flex items-center justify-between h-16">
          <Link href="/" className="flex items-center gap-2">
            <Image src="/logo.png" alt="Lonkind Logo" width={32} height={32} />
            <span className="text-xl font-bold">Lonkind</span>
          </Link>
          <Link href="/" passHref>
             <Button>Back to App</Button>
          </Link>
        </div>
      </header>
      <main className="container py-12 space-y-12">
        <Card>
          <CardHeader>
            <CardTitle className="text-4xl font-extrabold tracking-tight">App Policies</CardTitle>
            <CardDescription className="text-lg text-muted-foreground">
              Welcome to Lonkind! To ensure a great experience, please review our purpose and policies.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid md:grid-cols-2 gap-6 text-lg">
             <Link href="#guidelines" className="block p-6 rounded-lg border bg-card hover:bg-accent/50 transition-colors">
                <h3 className="text-2xl font-bold flex items-center mb-2"><UserCheck className="text-primary mr-3 h-6 w-6" /> Community Guidelines</h3>
                <p className="text-muted-foreground">The dos and don'ts for interacting within the Lonkind community.</p>
             </Link>
             <Link href="/terms" className="block p-6 rounded-lg border bg-card hover:bg-accent/50 transition-colors">
                <h3 className="text-2xl font-bold flex items-center mb-2"><FileText className="text-primary mr-3 h-6 w-6" /> Terms of Service</h3>
                <p className="text-muted-foreground">The legal agreement between you and Lonkind.</p>
             </Link>
          </CardContent>
        </Card>
        
        <Separator />

        <Card id="status">
            <CardHeader>
                <CardTitle className="text-4xl font-extrabold tracking-tight">Platform Information</CardTitle>
                <CardDescription className="text-lg text-muted-foreground">
                    Here's a look at how Lonkind is built.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-8 text-lg">
                <div className="space-y-4">
                    <h3 className="text-2xl font-bold flex items-center"><Smartphone className="text-green-500 mr-3 h-6 w-6" /> Platform: Progressive Web App (PWA)</h3>
                    <p>Lonkind is built for the modern web. It runs in any up-to-date web browser on <strong>desktop, iOS, and Android</strong>. For the best experience on mobile, you can &ldquo;install&rdquo; the app to your home screen directly from your browser. This provides an app-like feel, faster loading, and smoother performance.</p>
                </div>
            </CardContent>
        </Card>

        <Separator />

        <Card id="guidelines">
          <CardHeader>
            <CardTitle className="text-4xl font-extrabold tracking-tight">What Lonkind is For</CardTitle>
            <CardDescription className="text-lg text-muted-foreground">
              Our mission is to connect people around the world in a positive and authentic way. Please follow these guidelines.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-8 text-lg">
            <div className="space-y-4">
                <h3 className="text-2xl font-bold flex items-center"><UserCheck className="text-green-500 mr-3 h-6 w-6" /> Be Authentic and Respectful</h3>
                <p>Connect with friends, family, and new people in a genuine way. Treat everyone with respect. We do not tolerate harassment, bullying, or hate speech. We encourage positive conversations and connections.</p>
            </div>

            <div className="space-y-4">
                <h3 className="text-2xl font-bold flex items-center"><ShieldCheck className="text-green-500 mr-3 h-6 w-6" /> Protect Your Account</h3>
                <p>Your account's safety is your responsibility. We provide tools to protect your account, like identity confirmation for sign-in. Do not share your password or access codes with anyone.</p>
            </div>
            
            <div className="space-y-4">
                <h3 className="text-2xl font-bold flex items-center"><UploadCloud className="text-green-500 mr-3 h-6 w-6" /> Share Content Responsibly</h3>
                <p>You can share text, images, and videos. Only upload content that you own or have the right to share. Do not post harmful, explicit, or misleading content. All content should be appropriate for a global audience.</p>
            </div>

            <div className="space-y-4">
                <h3 className="text-2xl font-bold flex items-center"><CheckCircle className="text-green-500 mr-3 h-6 w-6" /> Follow the Law &amp; Disclose Paid Promotions</h3>
                <p>Respect all applicable local and international laws. Creators sharing paid brand deals must toggle Lonkind&apos;s <strong>Paid Partnership / Sponsored</strong> label, and paid ads targeting Nigeria must hold valid <strong>ARCON / Advertising Standards Panel (ASP)</strong> vetting approval where required. Do not use Lonkind for illegal activities or regulated goods.</p>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

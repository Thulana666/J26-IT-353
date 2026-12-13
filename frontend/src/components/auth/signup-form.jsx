"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeftIcon, BadgeAlertIcon, Loader2, MailCheckIcon, PillIcon, TruckIcon, WarehouseIcon } from "lucide-react";
import { register } from "@/app/signup/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MIN_PASSWORD_LENGTH, REGISTRATION_TYPES, emptyValues, joinSchema } from "@/lib/registration";

const ICONS = { pharmacy: PillIcon, warehouse: WarehouseIcon, delivery: TruckIcon };

const signInLink = (
  <p className="text-center text-sm text-muted-foreground">
    Already have an account?{" "}
    <Link href="/login" className="font-medium text-foreground underline-offset-4 hover:underline">
      Sign in
    </Link>
  </p>
);

// Step 1: what is being registered. No administrator options: platform
// administrators are promoted by the database owner, never through sign-up.
function TypeChoice({ onChoose }) {
  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle className="text-xl">Register your organization</CardTitle>
        <CardDescription>Choose the kind of organization you run. A PharmaTwin administrator reviews each registration.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {Object.entries(REGISTRATION_TYPES).map(([type, { title, description }]) => {
          const Icon = ICONS[type];
          return (
            <button
              key={type}
              type="button"
              onClick={() => onChoose(type)}
              className="flex items-start gap-3 rounded-lg border p-4 text-left transition-colors hover:bg-muted/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="grid gap-1">
                <span className="font-medium">{title}</span>
                <span className="text-sm text-muted-foreground">{description}</span>
              </span>
            </button>
          );
        })}
        <p className="pt-2 text-sm text-muted-foreground">
          Joining a team that is already registered?{" "}
          <button type="button" onClick={() => onChoose("join")} className="font-medium text-foreground underline-offset-4 hover:underline">
            Create a staff account
          </button>
          .
        </p>
        {signInLink}
      </CardContent>
    </Card>
  );
}

function TextField({ control, name, label, description, type = "text", autoComplete, placeholder }) {
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid}>
          <FieldLabel htmlFor={name}>{label}</FieldLabel>
          <Input
            {...field}
            id={name}
            type={type}
            autoComplete={autoComplete}
            placeholder={placeholder}
            aria-invalid={fieldState.invalid}
          />
          {description && <FieldDescription>{description}</FieldDescription>}
          <FieldError errors={[fieldState.error]} />
        </Field>
      )}
    />
  );
}

// Step 2: the form for the chosen type.
function RegistrationForm({ type, onBack }) {
  const config = REGISTRATION_TYPES[type];
  const isJoin = type === "join";
  const [isPending, startTransition] = useTransition();
  const [serverError, setServerError] = useState(null);
  const [confirmEmail, setConfirmEmail] = useState(false);
  const form = useForm({
    resolver: zodResolver(isJoin ? joinSchema : config.schema),
    defaultValues: emptyValues(type),
    mode: "onTouched",
  });

  const onSubmit = (values) =>
    startTransition(async () => {
      setServerError(null);
      const result = await register(type, values);
      if (!result) return;
      if (result.confirmEmail) return setConfirmEmail(true);
      setServerError(result.error ?? null);
      for (const [name, message] of Object.entries(result.fields ?? {})) form.setError(name, { message });
    });

  if (confirmEmail) {
    return (
      <Card className="w-full">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-xl">
            <MailCheckIcon className="size-5 text-muted-foreground" aria-hidden="true" />
            Confirm your email
          </CardTitle>
          <CardDescription>
            We sent a confirmation link to {form.getValues("email")}. Open it, then sign in to see your registration status.
          </CardDescription>
        </CardHeader>
        <CardContent>{signInLink}</CardContent>
      </Card>
    );
  }

  const { control } = form;
  return (
    <Card className="w-full">
      <CardHeader>
        <Button type="button" variant="ghost" size="sm" className="-ml-2 w-fit" onClick={onBack}>
          <ArrowLeftIcon aria-hidden="true" />
          Back
        </Button>
        <CardTitle className="text-xl">{isJoin ? "Create a staff account" : `Register a ${config.title.toLowerCase()}`}</CardTitle>
        <CardDescription>
          {isJoin
            ? "After you sign up, your organization's manager adds you to the team with your email address."
            : "Your organization can use PharmaTwin once an administrator approves the registration. You become its manager."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="grid gap-6">
          {serverError && (
            <Alert variant="destructive">
              <BadgeAlertIcon size={16} aria-hidden="true" className="translate-y-0.5" />
              <AlertDescription>{serverError}</AlertDescription>
            </Alert>
          )}
          <FieldGroup>
            {isJoin ? (
              <TextField control={control} name="fullName" label="Full name" autoComplete="name" placeholder="Jane Perera" />
            ) : (
              <>
                <TextField control={control} name="name" label={config.nameLabel} autoComplete="organization" />
                {config.registrationLabel && (
                  <TextField
                    control={control}
                    name="registrationNumber"
                    label={config.registrationLabel}
                    description="Where applicable. The administrator uses it to verify the registration."
                  />
                )}
                <TextField control={control} name="contactPerson" label="Contact person" autoComplete="name" placeholder="Jane Perera" />
                <div className="grid gap-5 sm:grid-cols-2">
                  <TextField control={control} name="phone" label="Phone" type="tel" autoComplete="tel" placeholder="+94 77 123 4567" />
                  <TextField control={control} name="address" label="Address" autoComplete="street-address" />
                </div>
              </>
            )}
            <TextField
              control={control}
              name="email"
              label="Email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              description={isJoin ? null : "You sign in with this email. It is also the organization's contact email."}
            />
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField
                control={control}
                name="password"
                label="Password"
                type="password"
                autoComplete="new-password"
                description={`At least ${MIN_PASSWORD_LENGTH} characters.`}
              />
              <TextField control={control} name="confirmPassword" label="Confirm password" type="password" autoComplete="new-password" />
            </div>
          </FieldGroup>
          <Button type="submit" size="lg" className="w-full" disabled={isPending}>
            {isPending && <Loader2 className="animate-spin" />}
            {isPending ? "Creating account..." : isJoin ? "Create account" : "Submit registration"}
          </Button>
          {signInLink}
        </form>
      </CardContent>
    </Card>
  );
}

export function SignupForm() {
  const [type, setType] = useState(null);
  return type ? <RegistrationForm key={type} type={type} onBack={() => setType(null)} /> : <TypeChoice onChoose={setType} />;
}
